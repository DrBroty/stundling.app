import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { admin, app, closeDb, resetDb, setupDb } from "./helpers";
import { DEMO_LEITUNG, DEMO_TEAM, resetDemoDb, seedDemo } from "../src/lib/demo";
import { asUser } from "../src/lib/db";
import { listShifts } from "../src/lib/plan";
import { listPeople } from "../src/lib/plan";
import { localDay, mondayOf } from "../src/lib/time";
import { zoneOf, decide, urls } from "../src/lib/hosts";

beforeAll(setupDb);
beforeEach(resetDb);
afterAll(closeDb);

describe("Demo-Daten", () => {
  it("legt Firma, Team, Dienstplan an; Leitung und Mitarbeiterin sind per Adresse auffindbar", async () => {
    const r = await seedDemo(app);
    const find = async (mail: string) => (await app.query("select id from auth_user_by_email($1)", [mail])).rows[0]?.id;
    expect(await find(DEMO_LEITUNG)).toBe(r.people.anja);
    expect(await find(DEMO_TEAM)).toBe(r.people.lea);
    const people = await asUser(app, r.people.anja, (c) => listPeople(c, r.companyId));
    expect(people.length).toBe(7);
    const week = mondayOf(localDay(new Date()));
    const shifts = await asUser(app, r.people.anja, (c) => listShifts(c, r.companyId, week, 14));
    expect(shifts.length).toBe(70);
    const entries = await admin.query("select count(*)::int as n from work_entries where company_id=$1", [r.companyId]);
    expect(entries.rows[0].n).toBe(70);
  });

  it("Mitarbeiterin sieht nur ihre Firma, nie fremde Daten (Mandantentrennung)", async () => {
    const r = await seedDemo(app);
    const other = await app.query("select count(*)::int as n from companies").then((x) => x.rows[0].n);
    expect(other).toBe(0); // ohne Benutzerkontext sieht die App-Rolle nichts
    const mine = await asUser(app, r.people.lea, (c) => c.query("select count(*)::int as n from companies").then((x) => x.rows[0].n));
    expect(mine).toBe(1);
  });

  it("Zurücksetzen löscht alles und legt das Schema neu an", async () => {
    await seedDemo(app);
    await resetDemoDb(admin);
    expect((await admin.query("select count(*)::int as n from users")).rows[0].n).toBe(0);
    await admin.query("alter role stundling_app login password 'app_pw'");
    const r = await seedDemo(app);
    expect(Object.keys(r.people).length).toBe(7);
  });
});

describe("Adressen (Host-Regeln)", () => {
  const env = { APP_HOST: "mein.stundling.app", WEB_HOST: "stundling.app", TERMINAL_HOST: "terminal.stundling.app", DEMO_HOST: "demo.stundling.app", APP_URL: "https://mein.stundling.app" };
  const u = urls(env);
  const z = (h: string) => zoneOf(h, env);

  it("erkennt die Zonen, Port und Großschreibung egal", () => {
    expect(z("mein.stundling.app")).toBe("app");
    expect(z("TERMINAL.stundling.app:443")).toBe("terminal");
    expect(z("demo.stundling.app")).toBe("demo");
    expect(z("www.stundling.app")).toBe("web");
    expect(z("localhost:3000")).toBe("other");
    expect(zoneOf("irgendwas", { DEMO_MODE: "1" })).toBe("demo");
  });
  it("mein: / geht zu Login oder App, kein Terminal", () => {
    expect(decide("app", "/", "GET", false, u)).toEqual({ redirect: "/login" });
    expect(decide("app", "/", "GET", true, u)).toEqual({ rewrite: "/app" });
    expect(decide("app", "/", "POST", true, u)).toEqual({ rewrite: "/app" });
    expect(decide("app", "/app", "GET", true, u)).toEqual({ redirect: "/" });
    expect(decide("app", "/app", "POST", true, u)).toBeNull();
    expect(decide("app", "/app", "GET", false, u)).toBeNull();
    expect(decide("app", "/app/plan", "GET", true, u)).toBeNull();
    expect(decide("app", "/terminal", "GET", false, u)).toEqual({ redirect: "https://terminal.stundling.app/" });
    expect(decide("app", "/terminal/koppeln/x", "GET", false, u)).toEqual({ redirect: "https://terminal.stundling.app/koppeln/x" });
    expect(decide("app", "/api/terminal/code", "POST", false, u)).toEqual({ status: 404 });
    expect(decide("app", "/s/abc", "GET", false, u)).toBeNull();
    expect(decide("app", "/demo", "GET", false, u)).toEqual({ redirect: "https://demo.stundling.app/" });
  });
  it("terminal: nur Stempeluhr, sonst 404", () => {
    expect(decide("terminal", "/", "GET", false, u)).toEqual({ rewrite: "/terminal" });
    expect(decide("terminal", "/manifest.webmanifest", "GET", false, u)).toEqual({ rewrite: "/terminal.webmanifest" });
    expect(decide("terminal", "/koppeln/abc", "GET", false, u)).toEqual({ rewrite: "/terminal/koppeln/abc" });
    expect(decide("terminal", "/terminal", "GET", false, u)).toEqual({ redirect: "/" });
    expect(decide("terminal", "/terminal/koppeln/abc", "GET", false, u)).toEqual({ redirect: "/koppeln/abc" });
    for (const p of ["/api/terminal/status", "/api/health", "/icon.svg", "/sw.js"]) expect(decide("terminal", p, "GET", false, u)).toBeNull();
    for (const p of ["/app", "/login", "/app/firma", "/api/passkey/login/options", "/api/zeit/sync", "/impressum"]) expect(decide("terminal", p, "GET", false, u)).toEqual({ status: 404 });
  });
  it("demo: keine echte Anmeldung, keine Zahlung, Konto nicht änderbar", () => {
    expect(decide("demo", "/", "GET", false, u)).toEqual({ rewrite: "/demo" });
    expect(decide("demo", "/demo", "GET", false, u)).toEqual({ redirect: "/" });
    for (const p of ["/login", "/register", "/forgot", "/reset/x", "/invite/x"]) expect(decide("demo", p, "GET", false, u)).toEqual({ redirect: "/" });
    for (const p of ["/api/passkey/login/verify", "/api/stripe/webhook", "/abo", "/terminal", "/api/terminal/code"]) expect(decide("demo", p, "POST", false, u)).toEqual({ status: 404 });
    expect(decide("demo", "/app/konto", "POST", true, u)).toEqual({ status: 403 });
    expect(decide("demo", "/app/konto", "GET", true, u)).toBeNull();
    expect(decide("demo", "/app/plan", "POST", true, u)).toBeNull();
  });
  it("ohne eigene Adressen (lokal) keine Umleitungsschleife", () => {
    const l = urls({ APP_URL: "http://localhost:3000" });
    expect(decide("app", "/demo", "GET", false, l)).toBeNull();
    expect(decide("web", "/terminal", "GET", false, l)).toBeNull();
  });
});
