import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { addMember, app, admin, closeDb, makeCompany, resetDb, setupDb } from "./helpers";
import { asUser } from "../src/lib/db";
import { AppError } from "../src/lib/service";
import {
  copyWeek, createLocation, createShift, createTemplate, deleteLocation, deleteShift, deleteTemplate, getShift, listLocations, listMyUpcoming,
  listPeople, listShifts, listTemplates, moveShift, setPublished, shiftMinutes, updateShift, type ShiftInput,
} from "../src/lib/plan";
import { fmtTime, isoWeek, mondayOf } from "../src/lib/time";

const MON = "2026-12-14"; // Montag
const NOW = new Date("2026-12-14T06:00:00Z");

describe("Plan: Zeit-Helfer", () => {
  it("Montag der Woche", () => {
    expect(mondayOf("2026-12-14")).toBe("2026-12-14");
    expect(mondayOf("2026-12-20")).toBe("2026-12-14"); // Sonntag
    expect(mondayOf("2026-12-17")).toBe("2026-12-14");
    expect(mondayOf("2027-01-01")).toBe("2026-12-28");
  });
  it("ISO-Kalenderwoche", () => {
    expect(isoWeek("2026-12-14")).toBe(51);
    expect(isoWeek("2027-01-01")).toBe(53); // 2026 hat 53 Wochen
    expect(isoWeek("2027-01-04")).toBe(1);
    expect(isoWeek("2024-12-30")).toBe(1);
  });
});

describe("Dienstplan (mit RLS)", () => {
  let o: Awaited<ReturnType<typeof makeCompany>>, emp: Awaited<ReturnType<typeof addMember>>, emp2: Awaited<ReturnType<typeof addMember>>, mgr: Awaited<ReturnType<typeof addMember>>;
  beforeAll(setupDb);
  afterAll(closeDb);
  beforeEach(async () => {
    await resetDb();
    o = await makeCompany("plan");
    emp = await addMember(o.userId, o.companyId, "employee");
    emp2 = await addMember(o.userId, o.companyId, "employee");
    mgr = await addMember(o.userId, o.companyId, "manager");
  });
  const fails = (p: Promise<unknown>) => p.then(() => "ok", (e) => (e instanceof AppError ? e.code : `db:${e.code}`));
  const input = (over: Partial<ShiftInput> = {}): ShiftInput => ({
    day: MON, start: "08:00", end: "16:00", breakMinutes: 30, userId: emp.userId, locationId: null, title: "Früh", note: "", ...over,
  });
  const create = (actor: string, over: Partial<ShiftInput> = {}, repeat?: { weekdays: number[]; untilDay: string }, companyId = o.companyId) =>
    asUser(app, actor, (c) => createShift(c, actor, companyId, input(over), repeat));
  const week = (viewer: string, from = MON, days = 7) => asUser(app, viewer, (c) => listShifts(c, o.companyId, from, days));

  it("Leitung legt an, Entwurf ist für Mitarbeiter unsichtbar, nach Veröffentlichen sichtbar", async () => {
    expect(await create(mgr.userId)).toBe(1);
    expect(await week(mgr.userId)).toHaveLength(1);
    expect(await week(emp.userId)).toHaveLength(0);
    expect(await asUser(app, o.userId, (c) => setPublished(c, o.companyId, MON, 7, true))).toBe(1);
    const seen = await week(emp2.userId); // auch Kollegen sehen den Teamplan
    expect(seen).toHaveLength(1);
    expect(seen[0].userId).toBe(emp.userId);
    expect(shiftMinutes(seen[0])).toBe(450);
    expect(await asUser(app, o.userId, (c) => setPublished(c, o.companyId, MON, 7, false))).toBe(1);
    expect(await week(emp.userId)).toHaveLength(0);
  });
  it("Mitarbeiter darf nichts ändern", async () => {
    expect(await fails(create(emp.userId))).toBe("forbidden");
    await create(mgr.userId);
    const [s] = await week(mgr.userId);
    await asUser(app, mgr.userId, (c) => setPublished(c, o.companyId, MON, 7, true));
    expect(await fails(asUser(app, emp.userId, (c) => updateShift(c, o.companyId, s.id, input({ title: "x" }))))).toBe("forbidden");
    expect(await fails(asUser(app, emp.userId, (c) => moveShift(c, o.companyId, s.id, { userId: emp.userId, day: "2026-12-15" })))).toBe("forbidden");
    expect(await fails(asUser(app, emp.userId, (c) => deleteShift(c, o.companyId, s.id, "one")))).toBe("forbidden");
    expect(await fails(asUser(app, emp.userId, (c) => setPublished(c, o.companyId, MON, 7, false)))).toBe("forbidden");
    expect((await admin.query("select 1 from shifts")).rowCount).toBe(1);
  });
  it("Überschneidung derselben Person: abgelehnt; direkt aneinander und offene Schichten: erlaubt", async () => {
    await create(mgr.userId);
    expect(await fails(create(mgr.userId, { start: "15:00", end: "20:00" }))).toBe("overlap");
    expect(await fails(create(mgr.userId, { start: "16:00", end: "20:00" }))).toBe("ok");
    expect(await fails(create(mgr.userId, { start: "10:00", end: "12:00", userId: emp2.userId }))).toBe("ok");
    expect(await fails(create(mgr.userId, { start: "09:00", end: "11:00", userId: null }))).toBe("ok");
    expect(await fails(create(mgr.userId, { start: "09:00", end: "11:00", userId: null }))).toBe("ok");
  });
  it("Nachtschicht über Mitternacht; falsche Eingaben", async () => {
    await create(mgr.userId, { start: "22:00", end: "06:00", breakMinutes: 30 });
    const [s] = await week(mgr.userId);
    expect(s.endsAt.getTime() - s.startsAt.getTime()).toBe(8 * 3600_000);
    expect(await fails(create(mgr.userId, { day: "2026-02-31" }))).toBe("invalid");
    expect(await fails(create(mgr.userId, { start: "8:00" }))).toBe("invalid");
    expect(await fails(create(mgr.userId, { start: "08:00", end: "08:30", breakMinutes: 60, day: "2026-12-16" }))).toBe("invalid");
    expect(await fails(create(mgr.userId, { title: "x".repeat(81), day: "2026-12-16" }))).toBe("invalid");
    expect(await fails(create(mgr.userId, { breakMinutes: -1, day: "2026-12-16" }))).toBe("invalid");
  });
  it("Person oder Standort aus fremder Firma: abgelehnt", async () => {
    const other = await makeCompany("fremd");
    const loc = await asUser(app, other.userId, async (c) => { await createLocation(c, other.companyId, "Fremd"); return (await listLocations(c, other.companyId))[0].id; });
    expect(await fails(create(mgr.userId, { userId: other.userId }))).toBe("invalid");
    expect(await fails(create(mgr.userId, { locationId: loc }))).toBe("invalid");
    expect(await fails(create(other.userId, {}, undefined, o.companyId))).toBe("forbidden");
    expect(await fails(create(other.userId, { userId: emp.userId }, undefined, other.companyId))).toBe("invalid");
  });
  it("Wiederholung: Wochentage bis Enddatum als Serie; Serie ab hier löschen", async () => {
    // Mo + Mi, 3 Wochen: 14., 16., 21., 23., 28., 30.12.
    expect(await create(mgr.userId, {}, { weekdays: [1, 3], untilDay: "2026-12-30" })).toBe(6);
    const all = await week(mgr.userId, MON, 21);
    expect(all).toHaveLength(6);
    expect(new Set(all.map((s) => s.seriesId)).size).toBe(1);
    expect(all[0].seriesId).not.toBeNull();
    const fromHere = all[2]; // 21.12.
    expect(await asUser(app, mgr.userId, (c) => deleteShift(c, o.companyId, fromHere.id, "series"))).toBe(4);
    expect(await week(mgr.userId, MON, 21)).toHaveLength(2);
    expect(await fails(create(mgr.userId, {}, { weekdays: [1], untilDay: "2026-12-01" }))).toBe("invalid");
    expect(await fails(create(mgr.userId, {}, { weekdays: [1], untilDay: "2028-12-01" }))).toBe("invalid");
    expect(await fails(create(mgr.userId, { day: "2027-01-04" }, { weekdays: [2], untilDay: "2027-01-05" }))).toBe("ok"); // Dienstag 5.1.
  });
  it("Wiederholung mit Überschneidung bricht komplett ab (nichts halb angelegt)", async () => {
    await create(mgr.userId, { day: "2026-12-21" });
    expect(await fails(create(mgr.userId, {}, { weekdays: [1], untilDay: "2026-12-28" }))).toBe("overlap");
    expect((await admin.query("select 1 from shifts")).rowCount).toBe(1);
  });
  it("Bearbeiten und Verschieben (Person, Tag), Uhrzeit bleibt, auch über Zeitumstellung", async () => {
    await create(mgr.userId, { day: "2027-03-26" }); // Freitag vor der Umstellung (28.3.)
    const [s] = await week(mgr.userId, "2027-03-22");
    await asUser(app, mgr.userId, (c) => moveShift(c, o.companyId, s.id, { userId: emp2.userId, day: "2027-03-29" }));
    const moved = (await asUser(app, mgr.userId, (c) => getShift(c, s.id)))!;
    expect(moved.userId).toBe(emp2.userId);
    expect(fmtTime(moved.startsAt)).toBe("08:00");
    expect(fmtTime(moved.endsAt)).toBe("16:00"); // Dauer bleibt 8 h
    await asUser(app, mgr.userId, (c) => moveShift(c, o.companyId, s.id, { userId: null, day: "2027-03-30" }));
    expect((await asUser(app, mgr.userId, (c) => getShift(c, s.id)))!.userId).toBeNull();
    await asUser(app, mgr.userId, (c) => updateShift(c, o.companyId, s.id, input({ day: "2027-03-30", start: "10:00", end: "14:00", title: "Spät", userId: emp.userId })));
    const upd = (await asUser(app, mgr.userId, (c) => getShift(c, s.id)))!;
    expect([upd.title, fmtTime(upd.startsAt), upd.userId]).toEqual(["Spät", "10:00", emp.userId]);
  });
  it("Verschieben auf eine Überschneidung: abgelehnt, Schicht bleibt", async () => {
    await create(mgr.userId, { day: "2026-12-15" });
    await create(mgr.userId, { day: MON });
    const [a] = await week(mgr.userId, MON, 1);
    expect(await fails(asUser(app, mgr.userId, (c) => moveShift(c, o.companyId, a.id, { userId: emp.userId, day: "2026-12-15" })))).toBe("overlap");
    expect((await asUser(app, mgr.userId, (c) => getShift(c, a.id)))!.startsAt).toEqual(a.startsAt);
  });
  it("Woche kopieren: Entwürfe mit gleichen Zeiten; Konflikt wird zur offenen Schicht", async () => {
    await create(mgr.userId, { day: MON });
    await create(mgr.userId, { day: "2026-12-16", userId: emp2.userId, start: "22:00", end: "06:00" });
    await asUser(app, mgr.userId, (c) => setPublished(c, o.companyId, MON, 7, true));
    await create(mgr.userId, { day: "2026-12-21", start: "09:00", end: "12:00" }); // belegt emp in der Zielwoche
    const r = await asUser(app, mgr.userId, (c) => copyWeek(c, mgr.userId, o.companyId, MON, "2026-12-21", 2));
    expect(r).toEqual({ created: 4, open: 1 });
    const w2 = await week(mgr.userId, "2026-12-21", 7);
    expect(w2).toHaveLength(3); // 2 kopiert + 1 schon vorhandene
    expect(w2.filter((s) => s.userId === null)).toHaveLength(1); // der Konflikt am Montag
    const w3 = await week(mgr.userId, "2026-12-28", 7);
    expect(w3).toHaveLength(2);
    expect(w3.every((s) => !s.published)).toBe(true);
    expect(w3.map((s) => fmtTime(s.startsAt)).sort()).toEqual(["08:00", "22:00"]);
    expect(await asUser(app, mgr.userId, (c) => copyWeek(c, mgr.userId, o.companyId, MON, "2026-12-15", 1)).catch((e) => e.code)).toBe("invalid");
    expect(await fails(asUser(app, mgr.userId, (c) => copyWeek(c, mgr.userId, o.companyId, MON, "2027-01-04", 13)))).toBe("invalid");
    expect(await fails(asUser(app, mgr.userId, (c) => copyWeek(c, mgr.userId, o.companyId, MON, MON, 1)))).toBe("invalid");
    expect(await fails(asUser(app, emp.userId, (c) => copyWeek(c, emp.userId, o.companyId, MON, "2027-01-04", 1)))).toBe("forbidden");
  });
  it("Standorte und Vorlagen: Leitung verwaltet, alle lesen, Duplikate abgelehnt", async () => {
    await asUser(app, mgr.userId, (c) => createLocation(c, o.companyId, "Haus A"));
    expect(await fails(asUser(app, mgr.userId, (c) => createLocation(c, o.companyId, "haus a")))).toBe("invalid");
    expect(await fails(asUser(app, emp.userId, (c) => createLocation(c, o.companyId, "Haus B")))).toBe("forbidden");
    const [loc] = await asUser(app, emp.userId, (c) => listLocations(c, o.companyId));
    expect(loc.name).toBe("Haus A");
    await asUser(app, mgr.userId, (c) => createTemplate(c, o.companyId, { name: "Früh", start: "06:00", end: "14:00", breakMinutes: 30, locationId: loc.id }));
    expect(await fails(asUser(app, mgr.userId, (c) => createTemplate(c, o.companyId, { name: "FRÜH", start: "07:00", end: "15:00", breakMinutes: 0, locationId: null })))).toBe("invalid");
    expect(await fails(asUser(app, mgr.userId, (c) => createTemplate(c, o.companyId, { name: "X", start: "07:00", end: "07:00", breakMinutes: 0, locationId: null })))).toBe("invalid");
    expect(await fails(asUser(app, mgr.userId, (c) => createTemplate(c, o.companyId, { name: "X", start: "25:00", end: "07:00", breakMinutes: 0, locationId: null })))).toBe("invalid");
    const [t] = await asUser(app, emp.userId, (c) => listTemplates(c, o.companyId));
    expect([t.start, t.end, t.breakMinutes, t.locationId]).toEqual(["06:00", "14:00", 30, loc.id]);
    expect(await fails(asUser(app, emp.userId, (c) => deleteTemplate(c, o.companyId, t.id)))).toBe("forbidden");
    // Standort löschen: Schichten bleiben ohne Standort
    await create(mgr.userId, { locationId: loc.id });
    await asUser(app, mgr.userId, (c) => deleteLocation(c, o.companyId, loc.id));
    expect((await week(mgr.userId))[0].locationId).toBeNull();
    await asUser(app, mgr.userId, (c) => deleteTemplate(c, o.companyId, t.id));
    expect(await asUser(app, mgr.userId, (c) => listTemplates(c, o.companyId))).toHaveLength(0);
  });
  it("Teamnamen für Mitglieder, nicht für Fremde; eigene kommende Schichten", async () => {
    const names = await asUser(app, emp.userId, (c) => listPeople(c, o.companyId));
    expect(names).toHaveLength(4);
    const other = await makeCompany("fremd2");
    expect(await asUser(app, other.userId, (c) => listPeople(c, o.companyId))).toEqual([]);
    await create(mgr.userId, { day: "2026-12-15" });
    expect(await asUser(app, emp.userId, (c) => listMyUpcoming(c, emp.userId, NOW))).toHaveLength(0); // Entwurf
    await asUser(app, mgr.userId, (c) => setPublished(c, o.companyId, MON, 7, true));
    expect(await asUser(app, emp.userId, (c) => listMyUpcoming(c, emp.userId, NOW))).toHaveLength(1);
    expect(await asUser(app, emp2.userId, (c) => listMyUpcoming(c, emp2.userId, NOW))).toHaveLength(0);
  });
});
