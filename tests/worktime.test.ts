import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { addMember, app, admin, closeDb, makeCompany, resetDb, setupDb } from "./helpers";
import { asUser } from "../src/lib/db";
import {
  applyStampEvent, cancelEntry, correctEntry, createManualEntry, getRunning, getSettings, listAudit, listEntries,
  listEntriesSince, saveSettings, type ManualInput,
} from "../src/lib/worktime";
import { netSeconds, overview, sollMinutes } from "../src/lib/calc";
import { addDays, fmtMinutes, localDay, monthRange, zonedToUtc } from "../src/lib/time";
import { AppError } from "../src/lib/service";

const NOW = new Date("2026-12-14T12:00:00Z"); // Montag 13:00 Berlin
const iso = (m: number) => new Date(NOW.getTime() + m * 60_000).toISOString();
const id = () => crypto.randomUUID();

describe("Zeit-Helfer", () => {
  it("rechnet Berliner Zeit richtig um (Winter, Sommer, Zeitumstellung)", () => {
    expect(zonedToUtc("2026-12-14", "08:00")?.toISOString()).toBe("2026-12-14T07:00:00.000Z");
    expect(zonedToUtc("2026-07-01", "08:00")?.toISOString()).toBe("2026-07-01T06:00:00.000Z");
    expect(zonedToUtc("2026-03-29", "03:30")?.toISOString()).toBe("2026-03-29T01:30:00.000Z"); // nach Umstellung
    expect(zonedToUtc("2026-10-25", "12:00")?.toISOString()).toBe("2026-10-25T11:00:00.000Z");
  });
  it("lehnt ungültige Eingaben ab", () => {
    expect(zonedToUtc("2026-02-31", "08:00")).toBeNull();
    expect(zonedToUtc("2026-12-14", "25:00")).toBeNull();
    expect(zonedToUtc("14.12.2026", "08:00")).toBeNull();
    expect(monthRange("2026-13")).toBeNull();
    expect(monthRange("2028-02")?.count).toBe(29);
  });
  it("Tag nach Berliner Zeit", () => {
    expect(localDay(new Date("2026-12-14T23:30:00Z"))).toBe("2026-12-15");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(fmtMinutes(450)).toBe("7:30 h");
    expect(fmtMinutes(-90, true)).toBe("−1:30 h");
  });
});

describe("Rechnen", () => {
  const base = { startedAt: new Date("2026-12-14T07:00:00Z"), endedAt: new Date("2026-12-14T15:00:00Z"), breakSeconds: 1800, breakStartedAt: null };
  it("Netto = Dauer minus Pause", () => expect(netSeconds(base, NOW)).toBe(7.5 * 3600));
  it("laufender Eintrag mit offener Pause", () => {
    const e = { startedAt: new Date("2026-12-14T10:00:00Z"), endedAt: null, breakSeconds: 600, breakStartedAt: new Date("2026-12-14T11:30:00Z") };
    expect(netSeconds(e, NOW)).toBe(4800);
  });
});

describe("Überstundenkonto und Monat", () => {
  const settings = { weeklyMinutes: 2400, balanceStartMinutes: 0, startDay: "2026-12-01" };
  const e = (day: string, h: number) => ({
    startedAt: zonedToUtc(day, "08:00")!, endedAt: new Date(zonedToUtc(day, "08:00")!.getTime() + h * 3600_000), breakSeconds: 0, breakStartedAt: null,
  });
  it("Soll nur Mo-Fr, 8 h bei 40 h/Woche", () => {
    expect(sollMinutes("2026-12-14", 2400)).toBe(480);
    expect(sollMinutes("2026-12-13", 2400)).toBe(0);
    expect(sollMinutes("2026-12-14", 1200)).toBe(240);
  });
  it("Soll zählt nur bis heute; Konto = Ist − Soll", () => {
    const entries = [e("2026-12-01", 9), e("2026-12-02", 7), e("2026-12-05", 2)]; // Sa
    const o = overview({ month: monthRange("2026-12")!, entries, settings, now: NOW });
    // Werktage 1.-14.12.: 10 Tage (1-4, 7-11, 14) = 4800 min Soll (14.12. zählt)
    expect(o.sollMin).toBe(10 * 480);
    expect(o.istMin).toBe((9 + 7 + 2) * 60);
    expect(o.diffMin).toBe(o.istMin - o.sollMin);
    expect(o.balanceMin).toBe(o.diffMin);
  });
  it("Startsaldo und Startdatum", () => {
    const o = overview({ month: monthRange("2026-12")!, entries: [e("2026-12-10", 8)], settings: { ...settings, startDay: "2026-12-10", balanceStartMinutes: 120 }, now: NOW });
    // 10., 11., 14. = 3 Tage Soll
    expect(o.sollMin).toBe(3 * 480);
    expect(o.balanceMin).toBe(120 + 480 - 3 * 480);
  });
  it("Arbeit vor dem Startdatum zählt im Monat (Ist), aber nicht im Konto", () => {
    const o = overview({ month: monthRange("2026-12")!, entries: [e("2026-12-03", 8)], settings: { ...settings, startDay: "2026-12-10" }, now: NOW });
    expect(o.istMin).toBe(480);
    expect(o.days.find((d) => d.day === "2026-12-03")?.sollMin).toBe(0);
    expect(o.balanceMin).toBe(-3 * 480); // 10., 11., 14. ohne Arbeit
  });
  it("Vergangener Monat: Konto bis Monatsende, danach nichts", () => {
    const o = overview({ month: monthRange("2026-12")!, entries: [], settings: { ...settings, startDay: "2026-11-01" }, now: new Date("2027-02-01T12:00:00Z") });
    // Nov: 21 Werktage, Dez: 23 Werktage -> bis 31.12.
    expect(o.balanceMin).toBe(-(21 + 23) * 480);
  });
  it("Zukünftiger Monat: kein Soll", () => {
    const o = overview({ month: monthRange("2027-03")!, entries: [], settings, now: NOW });
    expect(o.sollMin).toBe(0);
  });
});

describe("Stempeln und Nachtragen (mit RLS)", () => {
  let o: Awaited<ReturnType<typeof makeCompany>>, emp: Awaited<ReturnType<typeof addMember>>, mgr: Awaited<ReturnType<typeof addMember>>;
  beforeAll(setupDb);
  afterAll(closeDb);
  beforeEach(async () => {
    await resetDb();
    o = await makeCompany("zeit");
    emp = await addMember(o.userId, o.companyId, "employee");
    mgr = await addMember(o.userId, o.companyId, "manager");
  });
  const ev = (userId: string, type: string, entryId: string, at: string, companyId = o.companyId) =>
    asUser(app, userId, (c) => applyStampEvent(c, userId, { type, entryId, at, companyId }, NOW));
  const manual = (actor: string, target: string, over: Partial<ManualInput> = {}) =>
    asUser(app, actor, (c) => createManualEntry(c, actor, o.companyId, target,
      { day: "2026-12-10", start: "08:00", end: "16:30", breakMinutes: 30, note: "", reason: "vergessen", ...over }, NOW));
  const fails = async (p: Promise<unknown>) => p.then(() => "ok", (e) => (e instanceof AppError ? e.code : `db:${e.code}`));

  it("Start, Pause, Weiter, Stopp ergibt die richtige Netto-Zeit", async () => {
    const e1 = id();
    await ev(emp.userId, "start", e1, iso(-240));
    await ev(emp.userId, "pause", e1, iso(-120));
    await ev(emp.userId, "resume", e1, iso(-90));
    await ev(emp.userId, "stop", e1, iso(-30));
    const [x] = await asUser(app, emp.userId, (c) => listEntries(c, o.companyId, emp.userId, new Date(0), new Date("2030-01-01")));
    expect(x.endedAt?.toISOString()).toBe(iso(-30));
    expect(x.breakSeconds).toBe(1800);
    expect(netSeconds(x, NOW)).toBe((210 - 30) * 60);
    expect(await asUser(app, emp.userId, (c) => getRunning(c, emp.userId))).toBeNull();
  });
  it("Stopp während Pause beendet die Pause mit", async () => {
    const e1 = id();
    await ev(emp.userId, "start", e1, iso(-60));
    await ev(emp.userId, "pause", e1, iso(-30));
    await ev(emp.userId, "stop", e1, iso(-10));
    const [x] = await asUser(app, emp.userId, (c) => listEntries(c, o.companyId, emp.userId, new Date(0), new Date("2030-01-01")));
    expect(x.breakSeconds).toBe(20 * 60);
    expect(x.breakStartedAt).toBeNull();
  });
  it("Doppelt gesendete Ereignisse ändern nichts (Offline-Sync)", async () => {
    const e1 = id();
    const seq = [["start", -60], ["pause", -40], ["resume", -30], ["stop", -10]] as const;
    for (let round = 0; round < 3; round++) for (const [t, m] of seq) await ev(emp.userId, t, e1, iso(m));
    const rows = await admin.query("select break_seconds, ended_at from work_entries where id=$1", [e1]);
    expect(rows.rowCount).toBe(1);
    expect(rows.rows[0].break_seconds).toBe(600);
    expect(rows.rows[0].ended_at.toISOString()).toBe(iso(-10));
  });
  it("Nur ein laufender Eintrag pro Person", async () => {
    await ev(emp.userId, "start", id(), iso(-10));
    const r = await ev(emp.userId, "start", id(), iso(-5));
    expect(r.status).toBe("ignored");
    expect((await admin.query("select 1 from work_entries where user_id=$1", [emp.userId])).rowCount).toBe(1);
  });
  it("Ereignisse fremder Einträge wirken nicht", async () => {
    const e1 = id();
    await ev(emp.userId, "start", e1, iso(-60));
    expect((await ev(mgr.userId, "stop", e1, iso(-10))).status).toBe("ignored");
    expect((await ev(o.userId, "pause", e1, iso(-10))).status).toBe("ignored");
    expect((await admin.query("select ended_at from work_entries where id=$1", [e1])).rows[0].ended_at).toBeNull();
  });
  it("Stempeln in fremder Firma: abgelehnt", async () => {
    const other = await makeCompany("andere");
    expect(await fails(ev(emp.userId, "start", id(), iso(-5), other.companyId))).toBe("forbidden");
  });
  it("Zukunft und zu alte Zeitpunkte werden abgelehnt", async () => {
    expect(await fails(ev(emp.userId, "start", id(), iso(60)))).toBe("invalid");
    expect(await fails(ev(emp.userId, "start", id(), iso(-60 * 24 * 15)))).toBe("invalid");
    expect(await fails(asUser(app, emp.userId, (c) => applyStampEvent(c, emp.userId, { type: "start", entryId: "x", at: "gestern" }, NOW)))).toBe("invalid");
  });
  it("Stopp vor Start wird auf Start + 1 s begrenzt", async () => {
    const e1 = id();
    await ev(emp.userId, "start", e1, iso(-10));
    await ev(emp.userId, "stop", e1, iso(-20));
    const r = await admin.query("select ended_at - started_at as d from work_entries where id=$1", [e1]);
    expect(r.rows[0].d.seconds).toBe(1);
  });

  it("Nachtragen: Eintrag + Protokoll, Zeiten in Berliner Zeit", async () => {
    const eid = await manual(emp.userId, emp.userId);
    const [x] = await asUser(app, emp.userId, (c) => listEntries(c, o.companyId, emp.userId, new Date(0), new Date("2030-01-01")));
    expect(x.id).toBe(eid);
    expect(x.startedAt.toISOString()).toBe("2026-12-10T07:00:00.000Z");
    expect(x.breakSeconds).toBe(1800);
    const a = await asUser(app, emp.userId, (c) => listAudit(c, eid));
    expect(a.map((r) => r.action)).toEqual(["nachtrag"]);
    expect(a[0].reason).toBe("vergessen");
  });
  it("Nachtragen ohne Begründung, in der Zukunft, überlappend, Pause zu lang: abgelehnt", async () => {
    expect(await fails(manual(emp.userId, emp.userId, { reason: "  " }))).toBe("invalid");
    expect(await fails(manual(emp.userId, emp.userId, { day: "2026-12-20" }))).toBe("invalid");
    expect(await fails(manual(emp.userId, emp.userId, { breakMinutes: 600 }))).toBe("invalid");
    await manual(emp.userId, emp.userId, { day: "2026-12-09" });
    expect(await fails(manual(emp.userId, emp.userId, { day: "2026-12-09", start: "12:00", end: "13:00", breakMinutes: 0 }))).toBe("overlap");
  });
  it("Nachtschicht über Mitternacht", async () => {
    const eid = await manual(emp.userId, emp.userId, { day: "2026-12-08", start: "22:00", end: "06:00", breakMinutes: 30 });
    const e = await admin.query("select started_at, ended_at from work_entries where id=$1", [eid]);
    expect(e.rows[0].ended_at.toISOString()).toBe("2026-12-09T05:00:00.000Z");
  });
  it("Nachtragen für andere: nur Leitung/Inhaber", async () => {
    expect(await fails(manual(emp.userId, mgr.userId))).toBe("forbidden");
    expect(await fails(manual(mgr.userId, emp.userId))).toBe("ok");
    expect(await fails(manual(o.userId, emp.userId, { day: "2026-12-11" }))).toBe("ok");
    const other = await makeCompany("fremd");
    expect(await fails(manual(other.userId, emp.userId))).toBe("forbidden");
  });
  it("Korrigieren und Stornieren schreiben Vorher/Nachher ins Protokoll", async () => {
    const eid = await manual(emp.userId, emp.userId);
    await asUser(app, mgr.userId, (c) => correctEntry(c, mgr.userId, eid,
      { day: "2026-12-10", start: "08:00", end: "17:00", breakMinutes: 45, note: "Baustelle", reason: "Zeit stimmte nicht" }, NOW));
    await asUser(app, emp.userId, (c) => cancelEntry(c, emp.userId, eid, "doppelt erfasst"));
    const a = await asUser(app, emp.userId, (c) => listAudit(c, eid));
    expect(a.map((r) => r.action)).toEqual(["nachtrag", "korrektur", "storno"]);
    expect(a[1].before?.breakSeconds).toBe(1800);
    expect(a[1].after?.breakSeconds).toBe(2700);
    expect(a[2].after).toBeNull();
    // storniert: nicht mehr in Listen, nicht mehr änderbar
    expect(await asUser(app, emp.userId, (c) => listEntries(c, o.companyId, emp.userId, new Date(0), new Date("2030-01-01")))).toEqual([]);
    expect(await fails(asUser(app, emp.userId, (c) => cancelEntry(c, emp.userId, eid, "nochmal")))).toBe("invalid");
    // nicht gelöscht
    expect((await admin.query("select deleted_at from work_entries where id=$1", [eid])).rows[0].deleted_at).not.toBeNull();
  });
  it("Korrektur ohne Begründung und laufende Einträge: abgelehnt", async () => {
    const eid = await manual(emp.userId, emp.userId);
    const input = { day: "2026-12-10", start: "09:00", end: "16:00", breakMinutes: 0, note: "", reason: "" };
    expect(await fails(asUser(app, emp.userId, (c) => correctEntry(c, emp.userId, eid, input, NOW)))).toBe("invalid");
    expect(await fails(asUser(app, emp.userId, (c) => cancelEntry(c, emp.userId, eid, "")))).toBe("invalid");
    const run = id();
    await ev(emp.userId, "start", run, iso(-10));
    expect(await fails(asUser(app, emp.userId, (c) => cancelEntry(c, emp.userId, run, "weg")))).toBe("invalid");
  });
  it("Kollegen und fremde Firmen können nicht korrigieren oder stornieren", async () => {
    const eid = await manual(emp.userId, emp.userId);
    const colleague = await addMember(o.userId, o.companyId, "employee");
    const other = await makeCompany("fremd2");
    for (const u of [colleague.userId, other.userId])
      expect(await fails(asUser(app, u, (c) => cancelEntry(c, u, eid, "böse")))).toBe("notfound");
    expect((await admin.query("select deleted_at from work_entries where id=$1", [eid])).rows[0].deleted_at).toBeNull();
  });
  it("Einstellungen: nur Leitung; Standard 40 h und Beitrittsdatum", async () => {
    const d = await asUser(app, emp.userId, (c) => getSettings(c, o.companyId, emp.userId));
    expect(d).toMatchObject({ weeklyMinutes: 2400, balanceStartMinutes: 0 });
    expect(await fails(asUser(app, emp.userId, (c) => saveSettings(c, emp.userId, o.companyId, emp.userId, { weeklyHours: 10, balanceStartHours: 0, startDay: "2026-01-01" })))).toBe("forbidden");
    await asUser(app, mgr.userId, (c) => saveSettings(c, mgr.userId, o.companyId, emp.userId, { weeklyHours: 30, balanceStartHours: -2.5, startDay: "2026-11-01" }));
    expect(await asUser(app, emp.userId, (c) => getSettings(c, o.companyId, emp.userId))).toEqual({ weeklyMinutes: 1800, balanceStartMinutes: -150, startDay: "2026-11-01", prepMinutes: 0, adjustments: [] });
    expect(await asUser(app, o.userId, (c) => getSettings(c, o.companyId, "00000000-0000-4000-8000-000000000000"))).toBeNull();
    expect(await fails(asUser(app, mgr.userId, (c) => saveSettings(c, mgr.userId, o.companyId, emp.userId, { weeklyHours: 99, balanceStartHours: 0, startDay: "2026-11-01" })))).toBe("invalid");
  });
  it("Einträge ab Startdatum für das Konto", async () => {
    await manual(emp.userId, emp.userId, { day: "2026-11-30" });
    await manual(emp.userId, emp.userId, { day: "2026-12-02" });
    const list = await asUser(app, emp.userId, (c) => listEntriesSince(c, o.companyId, emp.userId, "2026-12-01"));
    expect(list).toHaveLength(1);
  });
});
