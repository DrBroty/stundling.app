import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { addMember, app, admin, closeDb, makeCompany, resetDb, setupDb } from "./helpers";
import { asUser } from "../src/lib/db";
import { applyStampEvent, correctEntry, getLastSync, resolveStampTime, touchSync, OFFLINE_MAX_MS, type StampEvent } from "../src/lib/worktime";
import { AppError } from "../src/lib/service";

const NOW = new Date("2026-12-14T12:00:00Z");
const at = (ms: number) => new Date(NOW.getTime() + ms).toISOString();
const MIN = 60_000;
const id = () => crypto.randomUUID();
const base = (over: Partial<StampEvent>): StampEvent => ({ type: "start", entryId: id(), at: at(0), companyId: id(), ...over });
const code = (f: () => unknown) => { try { f(); return "ok"; } catch (e) { return e instanceof AppError ? e.message : "fehler"; } };

describe("Zeit eines Stempels (rein)", () => {
  it("live: Server gewinnt, auch wenn die Gerätezeit eine Stunde falsch geht", () => {
    const r = resolveStampTime(base({ offline: false, at: at(-60 * MIN) }), NOW, null);
    expect(r.at.toISOString()).toBe(NOW.toISOString());
    expect(r.flag).toBe(true);
    expect(r.offline).toBe(false);
  });
  it("live: kleine Abweichung ist unauffällig", () => {
    const r = resolveStampTime(base({ offline: false, at: at(-20_000) }), NOW, null);
    expect(r.flag).toBe(false);
  });
  it("live: gemeldete Rückwärts-Uhr wird markiert", () => {
    expect(resolveStampTime(base({ offline: false, clockBack: true }), NOW, null).flag).toBe(true);
  });
  it("offline: Gerätezeit gilt, wenn sie nach dem letzten Serverkontakt liegt", () => {
    const r = resolveStampTime(base({ offline: true, at: at(-30 * MIN) }), NOW, new Date(at(-60 * MIN)));
    expect(r.at.toISOString()).toBe(at(-30 * MIN));
    expect(r.offline).toBe(true);
    expect(r.flag).toBe(false);
  });
  it("offline: nicht vor dem letzten Serverkontakt (Rückdatieren)", () => {
    expect(code(() => resolveStampTime(base({ offline: true, at: at(-3 * 60 * MIN) }), NOW, new Date(at(-30 * MIN))))).toContain("letzten Serverkontakt");
  });
  it("offline: nicht in der Zukunft", () => {
    expect(code(() => resolveStampTime(base({ offline: true, at: at(10 * MIN) }), NOW, null))).toContain("Zukunft");
  });
  it("offline: nicht älter als 48 Stunden", () => {
    expect(code(() => resolveStampTime(base({ offline: true, at: at(-OFFLINE_MAX_MS - MIN) }), NOW, null))).toContain("48 Stunden");
    expect(code(() => resolveStampTime(base({ offline: true, at: at(-OFFLINE_MAX_MS + MIN) }), NOW, null))).toBe("ok");
  });
  it("ohne Angabe gilt es als offline und ist begrenzt (alte Geräte, Fälschung)", () => {
    expect(code(() => resolveStampTime(base({ at: at(-3 * 86400_000) }), NOW, null))).toContain("48 Stunden");
  });
  it("offline mit Rückwärts-Uhr wird markiert", () => {
    expect(resolveStampTime(base({ offline: true, at: at(-MIN), clockBack: true }), NOW, null).flag).toBe(true);
  });
});

describe("Stempeln mit Herkunft der Zeit (mit RLS)", () => {
  let o: Awaited<ReturnType<typeof makeCompany>>, emp: Awaited<ReturnType<typeof addMember>>;
  beforeAll(setupDb);
  afterAll(closeDb);
  beforeEach(async () => {
    await resetDb();
    o = await makeCompany("stempel");
    emp = await addMember(o.userId, o.companyId, "employee");
  });
  const send = (userId: string, ev: Record<string, unknown>, last: Date | null = null) =>
    asUser(app, userId, (c) => applyStampEvent(c, userId, { companyId: o.companyId, ...ev }, NOW, last));
  const row = async (entryId: string) => (await admin.query("select started_at, ended_at, offline, time_flag, device_id from work_entries where id=$1", [entryId])).rows[0];

  it("live gestempelt: Serverzeit steht in der Datenbank, Gerätezeit egal", async () => {
    const e = id();
    await send(emp.userId, { type: "start", entryId: e, at: at(-120 * MIN), offline: false, deviceId: "geraet-1" });
    const r = await row(e);
    expect(r.started_at.toISOString()).toBe(NOW.toISOString());
    expect(r.offline).toBe(false);
    expect(r.time_flag).toBe("unsicher");
    expect(r.device_id).toBe("geraet-1");
  });
  it("offline gestempelt: Gerätezeit steht drin, Eintrag ist als offline markiert", async () => {
    const e = id();
    await send(emp.userId, { type: "start", entryId: e, at: at(-90 * MIN), offline: true }, new Date(at(-100 * MIN)));
    await send(emp.userId, { type: "stop", entryId: e, at: at(-10 * MIN), offline: true }, new Date(at(-100 * MIN)));
    const r = await row(e);
    expect(r.started_at.toISOString()).toBe(at(-90 * MIN));
    expect(r.ended_at.toISOString()).toBe(at(-10 * MIN));
    expect(r.offline).toBe(true);
    expect(r.time_flag).toBeNull();
  });
  it("Rückdatieren vor den letzten Serverkontakt wird abgelehnt und nichts gespeichert", async () => {
    const e = id();
    const res = await send(emp.userId, { type: "start", entryId: e, at: at(-600 * MIN), offline: true }, new Date(at(-30 * MIN))).then(() => "ok", (x) => (x as AppError).code);
    expect(res).toBe("invalid");
    expect((await admin.query("select 1 from work_entries where id=$1", [e])).rowCount).toBe(0);
  });
  it("letzter Serverkontakt wird je Person gespeichert und nur nach vorn verschoben", async () => {
    await asUser(app, emp.userId, (c) => touchSync(c, emp.userId, new Date(at(-5 * MIN))));
    await asUser(app, emp.userId, (c) => touchSync(c, emp.userId, new Date(at(-50 * MIN))));
    expect((await asUser(app, emp.userId, (c) => getLastSync(c, emp.userId)))?.toISOString()).toBe(at(-5 * MIN));
    expect(await asUser(app, o.userId, (c) => getLastSync(c, o.userId))).toBeNull();
  });
  it("Serverkontakt zählt je Gerät: PC online hindert das Handy nicht am Nachsenden", async () => {
    const as = <T>(fn: Parameters<typeof asUser<T>>[2]) => asUser(app, emp.userId, fn);
    await as((c) => touchSync(c, emp.userId, new Date(at(-120 * MIN)), "handy"));
    await as((c) => touchSync(c, emp.userId, new Date(at(-10 * MIN)), "pc"));
    const last = await as((c) => getLastSync(c, emp.userId, "handy"));
    expect(last?.toISOString()).toBe(at(-120 * MIN));
    expect(await send(emp.userId, { type: "start", entryId: id(), at: at(-60 * MIN), offline: true }, last)).toEqual({ status: "ok" });
    // Unbekanntes Gerät: strenger Rückfall auf den letzten Kontakt der Person
    expect((await as((c) => getLastSync(c, emp.userId, "neu")))?.toISOString()).toBe(at(-10 * MIN));
    expect((await asUser(app, o.userId, (c) => c.query("select 1 from stamp_sync_devices"))).rowCount).toBe(0);
  });
  it("Leitung beendet eine vergessene Uhr, die Person selbst und Kollegen nicht", async () => {
    const e = id();
    await send(emp.userId, { type: "start", entryId: e, at: at(-300 * MIN), offline: true });
    const input = { day: "2026-12-14", start: "08:00", end: "12:00", breakMinutes: 0, note: "", reason: "Uhr vergessen" };
    const end = (who: string) => asUser(app, who, (c) => correctEntry(c, who, e, input, NOW)).then(() => "ok", (x) => (x as AppError).code);
    const other = await addMember(o.userId, o.companyId, "employee");
    expect(await end(emp.userId)).toBe("invalid");
    expect(await end(other.userId)).toBe("notfound");
    expect(await end(o.userId)).toBe("ok");
    expect((await row(e)).ended_at.toISOString()).toBe("2026-12-14T11:00:00.000Z");
    // Spätes Ausstempeln vom Gerät ändert daran nichts mehr
    expect((await send(emp.userId, { type: "stop", entryId: e, at: at(0), offline: false })).status).toBe("ignored");
    expect((await admin.query("select action, actor_id from work_audit where entry_id=$1", [e])).rows).toEqual([{ action: "korrektur", actor_id: o.userId }]);
  });
  it("fremder Serverkontakt ist nicht lesbar (RLS)", async () => {
    await asUser(app, emp.userId, (c) => touchSync(c, emp.userId, NOW));
    const rows = await asUser(app, o.userId, (c) => c.query("select * from stamp_sync"));
    expect(rows.rowCount).toBe(0);
  });
});
