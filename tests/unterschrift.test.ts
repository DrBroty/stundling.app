import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { addMember, app, admin, closeDb, makeCompany, resetDb, setupDb } from "./helpers";
import { asUser } from "../src/lib/db";
import { AppError } from "../src/lib/service";
import { hashEntries, parseStrokes, signMonth, type SignerRole } from "../src/lib/signature";
import { cancelEntry, createManualEntry, loadMonth, saveSettings } from "../src/lib/worktime";

const NOW = new Date("2026-12-14T12:00:00Z");
const STROKES = JSON.stringify([[[10, 10], [50, 60], [90, 20]], [[100, 100], [140, 120]]]);

describe("Unterschrift: Prüfung der Striche", () => {
  it("nimmt gültige Striche und rundet auf eine Nachkommastelle", () => {
    const s = parseStrokes(JSON.stringify([[[10.123, 20.987], [30, 40]]]));
    expect(s[0][0]).toEqual([10.1, 21]);
  });
  it("lehnt leer, kaputt, außerhalb und zu viele Striche ab", () => {
    expect(() => parseStrokes("[]")).toThrow(AppError);
    expect(() => parseStrokes("kaputt")).toThrow(AppError);
    expect(() => parseStrokes("[[[1,1]]]")).toThrow(AppError); // nur 1 Punkt
    expect(() => parseStrokes(JSON.stringify([[[-1, 0], [5, 5]]]))).toThrow(AppError);
    expect(() => parseStrokes(JSON.stringify([[[0, 0], [601, 5]]]))).toThrow(AppError);
    expect(() => parseStrokes(JSON.stringify([Array.from({ length: 601 }, () => [1, 1])]))).toThrow(AppError);
    expect(() => parseStrokes(JSON.stringify(Array.from({ length: 31 }, () => [[1, 1], [2, 2]])))).toThrow(AppError);
  });
  it("sehr lange Unterschriften werden ausgedünnt, Anfang und Ende bleiben", () => {
    const big = Array.from({ length: 30 }, () => Array.from({ length: 600 }, (_, i) => [i, i / 3]));
    const s = parseStrokes(JSON.stringify(big));
    expect(s.flat().length).toBeLessThanOrEqual(4000);
    expect(s[0][0]).toEqual([0, 0]);
    expect(s[0].at(-1)).toEqual([599, 199.7]);
  });
  it("Hash ändert sich bei jeder Änderung, nicht bei der Reihenfolge", () => {
    const a = { id: "a", startedAt: new Date("2026-11-02T07:00:00Z"), endedAt: new Date("2026-11-02T15:00:00Z"), breakSeconds: 0, note: "" };
    const b = { ...a, id: "b", startedAt: new Date("2026-11-03T07:00:00Z"), endedAt: new Date("2026-11-03T15:00:00Z") };
    const h = hashEntries([a, b]);
    expect(h).toBe(hashEntries([b, a]));
    expect(h).toHaveLength(64);
    for (const changed of [{ ...a, breakSeconds: 60 }, { ...a, note: "x" }, { ...a, endedAt: new Date("2026-11-02T15:01:00Z") }, { ...a, id: "z" }])
      expect(hashEntries([changed, b])).not.toBe(h);
    expect(hashEntries([a])).not.toBe(h);
  });
});

describe("Unterschrift im Betrieb (mit RLS)", () => {
  let o: Awaited<ReturnType<typeof makeCompany>>, emp: Awaited<ReturnType<typeof addMember>>, mgr: Awaited<ReturnType<typeof addMember>>;
  beforeAll(setupDb);
  afterAll(closeDb);
  beforeEach(async () => {
    await resetDb();
    o = await makeCompany("sign");
    emp = await addMember(o.userId, o.companyId, "employee");
    mgr = await addMember(o.userId, o.companyId, "manager");
  });
  const fails = (p: Promise<unknown>) => p.then(() => "ok", (e) => (e instanceof AppError ? e.code : `db:${e.code}`));
  const sign = (actor: string, target: string, role: SignerRole, month = "2026-11", strokes = STROKES) =>
    asUser(app, actor, (c) => signMonth(c, actor, o.companyId, target, month, role, strokes, NOW));
  const entry = (day = "2026-11-10") => asUser(app, emp.userId, (c) => createManualEntry(c, emp.userId, o.companyId, emp.userId,
    { day, start: "08:00", end: "16:00", breakMinutes: 0, note: "", reason: "Test" }, NOW));
  const load = (viewer: string) => asUser(app, viewer, (c) => loadMonth(c, o.companyId, emp.userId, "2026-11", NOW));

  it("die längste erlaubte Unterschrift passt in die Datenbank", async () => {
    await entry();
    const big = Array.from({ length: 30 }, () => Array.from({ length: 600 }, (_, i) => [i + 0.3, (i / 3) + 0.17]));
    expect(await fails(sign(emp.userId, emp.userId, "employee", "2026-11", JSON.stringify(big)))).toBe("ok");
  });

  it("geändertes Soll macht die Unterschrift ungültig, neu unterschreiben geht", async () => {
    await entry();
    await sign(emp.userId, emp.userId, "employee");
    await asUser(app, o.userId, (c) => saveSettings(c, o.userId, o.companyId, emp.userId, { weeklyHours: 20, balanceStartHours: 0, startDay: "2026-11-01" }));
    expect((await load(emp.userId))!.signatures[0].valid).toBe(false);
    await sign(emp.userId, emp.userId, "employee");
    expect((await load(emp.userId))!.signatures[0].valid).toBe(true);
    // Unterschriften aus älteren Versionen (ohne Fingerabdruck des Solls) bleiben gültig
    await admin.query("update month_signatures set days_hash = null where days_hash = (select days_hash from month_signatures order by signed_at desc limit 1)");
    await asUser(app, o.userId, (c) => saveSettings(c, o.userId, o.companyId, emp.userId, { weeklyHours: 30, balanceStartHours: 0, startDay: "2026-11-01" }));
    expect((await load(emp.userId))!.signatures[0].valid).toBe(true);
  });

  it("Mitarbeiter und Leitung unterschreiben; beide erscheinen in den Monatsdaten", async () => {
    await entry();
    await sign(emp.userId, emp.userId, "employee");
    await sign(mgr.userId, emp.userId, "lead");
    const d = await load(mgr.userId);
    expect(d?.signatures.map((s) => [s.role, s.valid]).sort()).toEqual([["employee", true], ["lead", true]]);
    expect(d?.signatures[0].strokes.length).toBe(2);
    // der Mitarbeiter sieht beide Unterschriften zu seinem Monat
    expect((await load(emp.userId))?.signatures).toHaveLength(2);
  });
  it("Änderung danach macht die Unterschrift ungültig; neu unterschreiben geht", async () => {
    const e1 = await entry();
    await sign(emp.userId, emp.userId, "employee");
    await entry("2026-11-11");
    expect((await load(emp.userId))?.signatures[0].valid).toBe(false);
    await sign(emp.userId, emp.userId, "employee"); // neuer Stand
    expect((await load(emp.userId))?.signatures[0].valid).toBe(true);
    // Stornieren ändert wieder
    await asUser(app, emp.userId, (c) => cancelEntry(c, emp.userId, e1, "doppelt"));
    expect((await load(emp.userId))?.signatures[0].valid).toBe(false);
    expect((await admin.query("select 1 from month_signatures")).rowCount).toBe(2); // Verlauf bleibt
  });
  it("Doppelt auf demselben Stand: abgelehnt", async () => {
    await entry();
    await sign(emp.userId, emp.userId, "employee");
    expect(await fails(sign(emp.userId, emp.userId, "employee"))).toBe("invalid");
  });
  it("Rollenregeln: Mitarbeiter nicht für andere und nicht als Leitung; fremde Firma nie", async () => {
    expect(await fails(sign(mgr.userId, emp.userId, "employee"))).toBe("forbidden");
    expect(await fails(sign(emp.userId, emp.userId, "lead"))).toBe("forbidden");
    expect(await fails(sign(emp.userId, mgr.userId, "lead"))).toBe("forbidden");
    expect(await fails(sign(mgr.userId, mgr.userId, "lead"))).toBe("forbidden"); // eigene Zeit nur Inhaber
    expect(await fails(sign(o.userId, o.userId, "lead"))).toBe("ok");
    const other = await makeCompany("fremd");
    expect(await fails(sign(other.userId, emp.userId, "lead"))).toBe("forbidden");
    expect(await fails(sign(other.userId, emp.userId, "employee"))).toBe("forbidden");
  });
  it("Nur nach Monatsende, nur gültige Striche", async () => {
    expect(await fails(sign(emp.userId, emp.userId, "employee", "2026-12"))).toBe("invalid");
    expect(await fails(sign(emp.userId, emp.userId, "employee", "2026-13"))).toBe("invalid");
    expect(await fails(sign(emp.userId, emp.userId, "employee", "2026-11", "[]"))).toBe("invalid");
  });
});
