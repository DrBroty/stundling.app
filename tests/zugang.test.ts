import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { randomUUID } from "node:crypto";
import { addMember, admin, app, closeDb, makeCompany, PW, resetDb, setupDb } from "./helpers";
import { asUser } from "../src/lib/db";
import { deleteAccount } from "../src/lib/account";
import { applySubscription, assertOpen, startCheckout } from "../src/lib/billing";
import { deleteCompany } from "../src/lib/company";
import { companyOf, inCompany, pickCompany, requireOpen } from "../src/lib/access";
import { safeNext } from "../src/lib/next-path";
import { pushEndpointOk } from "../src/lib/push";
import { applyStampEvent } from "../src/lib/worktime";

const realFetch = globalThis.fetch;
let calls: string[] = [];
let subs: { id: string; status: string }[] = [];
let stripeDown = false;

beforeAll(setupDb);
beforeEach(async () => {
  await resetDb();
  process.env.STRIPE_SECRET_KEY = "sk_test_x";
  globalThis.__pool = app;
  calls = []; subs = []; stripeDown = false;
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    const u = new URL(url);
    calls.push(`${init?.method} ${u.pathname}`);
    if (stripeDown) return Response.json({ error: { message: "kaputt" } }, { status: 500 });
    if (init?.method === "GET" && u.pathname === "/v1/subscriptions") return Response.json({ data: subs });
    if (init?.method === "DELETE") return Response.json({});
    return Response.json({ id: "cus_neu", url: "https://checkout.test" });
  }) as typeof fetch;
});
afterEach(() => { delete process.env.STRIPE_SECRET_KEY; globalThis.fetch = realFetch; });
afterAll(async () => { globalThis.__pool = undefined; await closeDb(); });

const as = <T>(u: string, fn: Parameters<typeof asUser<T>>[2]) => asUser(app, u, fn);
const pause = (cid: string, daysAgo = 20) => admin.query("update billing set trial_ends_at = now() - make_interval(days => $2) where company_id=$1", [cid, daysAgo]);
const code = (p: Promise<unknown>) => p.then(() => "ok", (e) => (e as { code?: string }).code ?? String((e as { digest?: string }).digest ?? e));

describe("Ziel nach der Anmeldung", () => {
  it("nur Pfade in der App", () => {
    for (const ok of ["/app", "/s/abc", "/app/plan?woche=2026-12-21&ort=x#a"]) expect(safeNext(ok)).toBe(ok);
    for (const bad of ["//evil.test", "/\\evil.test", "/\t/evil.test", "/\n/evil.test", "/.//evil.test", "/x/..//evil.test", "https://evil.test", "javascript:alert(1)", "", null, undefined])
      expect(safeNext(bad)).toBe("/app");
  });
});

describe("Push-Adressen", () => {
  it("nur bekannte Dienste über https", () => {
    for (const ok of ["https://fcm.googleapis.com/fcm/send/x", "https://updates.push.services.mozilla.com/wpush/v2/x", "https://web.push.apple.com/x", "https://db5p.notify.windows.com/w/?token=x"]) expect(pushEndpointOk(ok)).toBe(true);
    for (const bad of ["http://fcm.googleapis.com/x", "https://127.0.0.1/x", "https://fcm.googleapis.com:8443/x", "https://a@fcm.googleapis.com/x", "https://fcm.googleapis.com.evil.test/x", "https://evilpush.apple.com/x", "https://db/x", "x"]) expect(pushEndpointOk(bad)).toBe(false);
  });
});

describe("Pausierte Firma", () => {
  it("Aktionen sind gesperrt, andere Firmen nicht", async () => {
    const a = await makeCompany("A"), b = await makeCompany("B");
    await pause(a.companyId);
    expect(await code(inCompany(a.userId, a.companyId, async () => 1))).toBe("paused");
    expect(await code(inCompany(b.userId, b.companyId, async () => 1))).toBe("ok");
    expect(await code(as(a.userId, (c) => assertOpen(c, a.companyId)))).toBe("paused");
    delete process.env.STRIPE_SECRET_KEY; // ohne Bezahlung keine Sperre
    expect(await code(inCompany(a.userId, a.companyId, async () => 1))).toBe("ok");
  });

  it("Firma wird auch über den Eintrag erkannt", async () => {
    const a = await makeCompany("A");
    const id = randomUUID();
    await as(a.userId, (c) => applyStampEvent(c, a.userId, { type: "start", entryId: id, at: new Date().toISOString(), companyId: a.companyId, offline: false }));
    await pause(a.companyId);
    expect(await code(inCompany(a.userId, companyOf("work_entries", id), async () => 1))).toBe("paused");
    expect(await code(inCompany(a.userId, companyOf("work_entries", "quatsch"), async () => 1))).toBe("ok"); // die Aktion selbst lehnt ab
  });

  it("Stempeln: Beginnen gesperrt, Beenden geht, alte Offline-Stempel kommen an", async () => {
    const a = await makeCompany("A");
    const start = (at: Date, offline: boolean, last: Date | null = null) => as(a.userId, (c) =>
      applyStampEvent(c, a.userId, { type: "start", entryId: randomUUID(), at: at.toISOString(), companyId: a.companyId, offline }, new Date(), last));
    const id = randomUUID();
    await as(a.userId, (c) => applyStampEvent(c, a.userId, { type: "start", entryId: id, at: new Date().toISOString(), companyId: a.companyId, offline: false }));
    await pause(a.companyId, 8);
    const r = await as(a.userId, (c) => applyStampEvent(c, a.userId, { type: "stop", entryId: id, at: new Date().toISOString(), offline: false }));
    expect(r.status).toBe("ok");
    expect(await code(start(new Date(), false))).toBe("paused");
    const yesterday = new Date(Date.now() - 30 * 3600_000); // da lief die Schonfrist noch
    expect((await start(yesterday, true, new Date(Date.now() - 40 * 3600_000))).status).toBe("ok");
  });

  it("Seiten nehmen die erste nutzbare Firma, sonst Weiterleitung zum Abo", async () => {
    const a = await makeCompany("A"), b = await makeCompany("B");
    await admin.query("insert into memberships(company_id,user_id,role) values ($1,$2,'employee')", [b.companyId, a.userId]);
    await pause(a.companyId);
    expect((await as(a.userId, (c) => pickCompany(c, a.userId))).current?.companyId).toBe(b.companyId);
    expect(await code(as(a.userId, (c) => pickCompany(c, a.userId, a.companyId)))).toContain(`/abo?firma=${a.companyId}`);
    expect(await code(as(a.userId, (c) => requireOpen(c, a.companyId)))).toContain("/abo");
    await pause(b.companyId);
    expect(await code(as(a.userId, (c) => pickCompany(c, a.userId)))).toContain("/abo");
  });
});

describe("Abo und Löschen", () => {
  const withSub = async (cid: string, uid: string, status = "active") => {
    await as(uid, (c) => c.query("select billing_set_customer($1,$2)", [cid, `cus_${cid}`]));
    const sub = (id: string, st: string) => ({ id, customer: `cus_${cid}`, status: st, metadata: { company_id: cid }, items: { data: [{ id: "si", price: { unit_amount: 200, product: "p", recurring: { interval: "month" } } }] } });
    await applySubscription(app, sub("sub_neu", status));
    subs = [{ id: "sub_neu", status }, { id: "sub_alt", status: "canceled" }];
    return sub;
  };

  it("Firma löschen beendet das Abo", async () => {
    const a = await makeCompany("A");
    await withSub(a.companyId, a.userId);
    await as(a.userId, (c) => deleteCompany(c, a.userId, a.companyId, PW, "A"));
    expect(calls).toEqual(["GET /v1/subscriptions", "DELETE /v1/subscriptions/sub_neu"]);
  });

  it("Stripe nicht erreichbar: nichts wird gelöscht", async () => {
    const a = await makeCompany("A");
    await withSub(a.companyId, a.userId);
    stripeDown = true;
    expect(await code(as(a.userId, (c) => deleteCompany(c, a.userId, a.companyId, PW, "A")))).toBe("billing");
    expect(await code(as(a.userId, (c) => deleteAccount(c, a.userId, PW)))).toBe("billing");
    expect((await admin.query("select 1 from companies where id=$1", [a.companyId])).rowCount).toBe(1);
    expect((await admin.query("select 1 from users where id=$1 and password_hash is not null", [a.userId])).rowCount).toBe(1);
  });

  it("Konto löschen beendet das Abo der Einzelfirma, das einer fremden Firma nicht", async () => {
    const a = await makeCompany("A");
    await withSub(a.companyId, a.userId);
    const e = await addMember(a.userId, a.companyId, "employee");
    await as(e.userId, (c) => deleteAccount(c, e.userId, PW));
    expect(calls).toEqual([]);
    await as(a.userId, (c) => deleteAccount(c, a.userId, PW));
    expect(calls).toContain("DELETE /v1/subscriptions/sub_neu");
  });

  it("kein zweites Abo bei offener Zahlung oder wenn Stripe schon eins kennt", async () => {
    const a = await makeCompany("A");
    const go = () => as(a.userId, (c) => startCheckout(c, a.companyId, { email: "a@a.test" }));
    expect(await go()).toBe("https://checkout.test");
    subs = [{ id: "sub_1", status: "active" }];
    expect(await code(go())).toBe("invalid");
    await withSub(a.companyId, a.userId, "past_due");
    expect(await code(go())).toBe("invalid");
  });

  it("das Ende eines alten Abos überschreibt das neue nicht", async () => {
    const a = await makeCompany("A");
    const sub = await withSub(a.companyId, a.userId);
    await applySubscription(app, sub("sub_alt", "canceled"));
    const st = async () => (await admin.query("select status, stripe_subscription_id as s from billing where company_id=$1", [a.companyId])).rows[0];
    expect(await st()).toEqual({ status: "active", s: "sub_neu" });
    await applySubscription(app, sub("sub_neu", "canceled"));
    expect((await st()).status).toBe("canceled");
  });
});
