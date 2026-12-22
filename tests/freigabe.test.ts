import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { addMember, app, admin, closeDb, makeCompany, resetDb, setupDb } from "./helpers";
import { asUser } from "../src/lib/db";
import { AppError } from "../src/lib/service";
import { approveMonth, fillBasis, getApproval, revokeApproval } from "../src/lib/approval";
import { cancelAbsence, createAbsence, decideAbsence } from "../src/lib/absence";
import { updateProfile } from "../src/lib/account";
import { addBooking } from "../src/lib/balance";
import { cancelEntry, correctEntry, createManualEntry, loadMonth, saveSettings, type ManualInput } from "../src/lib/worktime";

const NOW = new Date("2026-12-14T12:00:00Z");

describe("Freigabe und Sperre", () => {
  let o: Awaited<ReturnType<typeof makeCompany>>, emp: Awaited<ReturnType<typeof addMember>>, mgr: Awaited<ReturnType<typeof addMember>>;
  beforeAll(setupDb);
  afterAll(closeDb);
  beforeEach(async () => {
    await resetDb();
    o = await makeCompany("freigabe");
    emp = await addMember(o.userId, o.companyId, "employee");
    mgr = await addMember(o.userId, o.companyId, "manager");
  });
  const fails = (p: Promise<unknown>) => p.then(() => "ok", (e) => (e instanceof AppError ? e.code : `db:${e.code}`));
  const manual = (actor: string, target: string, over: Partial<ManualInput> = {}) =>
    asUser(app, actor, (c) => createManualEntry(c, actor, o.companyId, target,
      { day: "2026-11-10", start: "08:00", end: "16:00", breakMinutes: 0, note: "", reason: "Test", ...over }, NOW));
  const approve = (actor: string, target: string, month = "2026-11") =>
    asUser(app, actor, (c) => approveMonth(c, actor, o.companyId, target, month, NOW));
  const revoke = (actor: string, target: string, reason = "Fehler gefunden", month = "2026-11") =>
    asUser(app, actor, (c) => revokeApproval(c, actor, o.companyId, target, month, reason));

  it("Leitung gibt vergangenen Monat frei, danach ist er gesperrt", async () => {
    const e1 = await manual(emp.userId, emp.userId);
    await approve(mgr.userId, emp.userId);
    const a = await asUser(app, emp.userId, (c) => getApproval(c, o.companyId, emp.userId, "2026-11"));
    expect(a).not.toBeNull();
    expect(await fails(manual(emp.userId, emp.userId, { day: "2026-11-11" }))).toBe("locked");
    expect(await fails(manual(mgr.userId, emp.userId, { day: "2026-11-12" }))).toBe("locked");
    const input = { day: "2026-11-10", start: "09:00", end: "15:00", breakMinutes: 0, note: "", reason: "x y z" };
    expect(await fails(asUser(app, emp.userId, (c) => correctEntry(c, emp.userId, e1, input, NOW)))).toBe("locked");
    expect(await fails(asUser(app, mgr.userId, (c) => cancelEntry(c, mgr.userId, e1, "weg")))).toBe("locked");
    // andere Monate und andere Personen bleiben frei
    await manual(emp.userId, emp.userId, { day: "2026-12-02" });
    await manual(mgr.userId, mgr.userId, { day: "2026-11-11" });
  });
  it("Verschieben in einen gesperrten Monat und heraus: abgelehnt", async () => {
    const dec = await manual(emp.userId, emp.userId, { day: "2026-12-02" });
    const nov = await manual(emp.userId, emp.userId, { day: "2026-11-02" });
    await approve(o.userId, emp.userId);
    const into = { day: "2026-11-20", start: "08:00", end: "12:00", breakMinutes: 0, note: "", reason: "Verschoben" };
    expect(await fails(asUser(app, emp.userId, (c) => correctEntry(c, emp.userId, dec, into, NOW)))).toBe("locked");
    const out = { ...into, day: "2026-12-03" };
    expect(await fails(asUser(app, emp.userId, (c) => correctEntry(c, emp.userId, nov, out, NOW)))).toBe("locked");
  });
  it("Datenbank sperrt auch an der App-Logik vorbei (Berliner Monatsgrenze)", async () => {
    const e1 = await manual(emp.userId, emp.userId);
    await approve(mgr.userId, emp.userId);
    const code = (p: Promise<unknown>) => p.then(() => "ok", (e) => String(e.code));
    expect(await code(asUser(app, emp.userId, (c) => c.query("update work_entries set note='x' where id=$1", [e1])))).toBe("23514");
    expect(await code(asUser(app, emp.userId, (c) => c.query("update work_entries set deleted_at=now() where id=$1", [e1])))).toBe("23514");
    const ins = (at: string) => asUser(app, emp.userId, (c) => c.query(
      "insert into work_entries(id,company_id,user_id,started_at,ended_at,source,created_by) values ($1,$2,$3,$4::timestamptz,$4::timestamptz + interval '1 hour','manual',$3)",
      [crypto.randomUUID(), o.companyId, emp.userId, at]));
    expect(await code(ins("2026-11-30T22:30:00Z"))).toBe("23514"); // 23:30 Berlin, noch November
    expect(await code(ins("2026-11-30T23:30:00Z"))).toBe("ok"); // 00:30 Berlin, schon Dezember
  });
  it("Nur Leitung/Inhaber, nur eigene Firma, nur vergangene Monate", async () => {
    expect(await fails(approve(emp.userId, emp.userId))).toBe("forbidden");
    const other = await makeCompany("fremd");
    expect(await fails(approve(other.userId, emp.userId))).toBe("forbidden");
    expect(await fails(approve(mgr.userId, emp.userId, "2026-12"))).toBe("invalid"); // läuft noch
    expect(await fails(approve(mgr.userId, emp.userId, "2027-01"))).toBe("invalid");
    expect(await fails(approve(mgr.userId, emp.userId, "2026-13"))).toBe("invalid");
  });
  it("Eigene Zeit gibt nur der Inhaber frei", async () => {
    expect(await fails(approve(mgr.userId, mgr.userId))).toBe("forbidden");
    expect(await fails(approve(o.userId, o.userId))).toBe("ok");
  });
  it("Laufender Eintrag blockiert die Freigabe; doppelte Freigabe wird abgelehnt", async () => {
    const run = crypto.randomUUID();
    // Älter als 48 Stunden geht nicht mehr über die Stempeluhr: Eintrag direkt anlegen.
    await admin.query("insert into work_entries(id,company_id,user_id,started_at,source,created_by) values ($1,$2,$3,'2026-11-30T12:00:00Z','timer',$3)", [run, o.companyId, emp.userId]);
    expect(await fails(approve(mgr.userId, emp.userId, "2026-11"))).toBe("invalid");
    await admin.query("update work_entries set ended_at='2026-11-30T14:00:00Z' where id=$1", [run]);
    expect(await fails(approve(mgr.userId, emp.userId))).toBe("ok");
    expect(await fails(approve(mgr.userId, emp.userId))).toBe("invalid");
  });
  it("Aufheben braucht Begründung und Leitung; Verlauf bleibt erhalten", async () => {
    await approve(mgr.userId, emp.userId);
    expect(await fails(revoke(mgr.userId, emp.userId, "  "))).toBe("invalid");
    expect(await fails(revoke(emp.userId, emp.userId))).toBe("forbidden");
    await revoke(mgr.userId, emp.userId);
    expect(await asUser(app, emp.userId, (c) => getApproval(c, o.companyId, emp.userId, "2026-11"))).toBeNull();
    expect(await fails(manual(emp.userId, emp.userId, { day: "2026-11-11" }))).toBe("ok");
    expect(await fails(revoke(mgr.userId, emp.userId))).toBe("invalid"); // nichts mehr aufzuheben
    await approve(mgr.userId, emp.userId); // neu freigeben geht
    const hist = await admin.query("select revoked_at, revoke_reason from month_approvals order by approved_at");
    expect(hist.rowCount).toBe(2);
    expect(hist.rows[0].revoke_reason).toBe("Fehler gefunden");
    expect(hist.rows[1].revoked_at).toBeNull();
  });
  it("Monatsdaten enthalten den Freigabestatus", async () => {
    await manual(emp.userId, emp.userId);
    expect((await asUser(app, emp.userId, (c) => loadMonth(c, o.companyId, emp.userId, "2026-11", NOW)))?.approval).toBeNull();
    await approve(mgr.userId, emp.userId);
    const d = await asUser(app, emp.userId, (c) => loadMonth(c, o.companyId, emp.userId, "2026-11", NOW));
    expect(d?.approval).not.toBeNull();
    expect(d?.entries).toHaveLength(1);
    expect(await asUser(app, o.userId, (c) => loadMonth(c, o.companyId, "00000000-0000-4000-8000-000000000000", "2026-11", NOW))).toBeNull();
  });

  it("Jugendliche: Woche über die Monatsgrenze zählt zusammen und erscheint genau einmal", async () => {
    await asUser(app, emp.userId, (c) => updateProfile(c, emp.userId, { name: "Jo", street: "", zip: "", city: "", phone: "", birthday: "2010-01-01" }));
    for (const day of ["2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"]) await manual(emp.userId, emp.userId, { day, start: "08:00", end: "17:30", breakMinutes: 60 });
    const week = async (m: string) => (await asUser(app, o.userId, (c) => loadMonth(c, o.companyId, emp.userId, m, NOW)))!.findings.filter((f) => f.rule === "Wochenarbeitszeit").map((f) => f.day);
    expect(await week("2026-11")).toEqual(["2026-11-30"]);
    expect(await week("2026-12")).toEqual([]);
  });

  describe("Festgehaltener Stand", () => {
    const S = { balanceStartHours: 0, startDay: "2026-10-01" };
    const settings = (h: number, over = {}) => asUser(app, o.userId, (c) => saveSettings(c, o.userId, o.companyId, emp.userId, { weeklyHours: h, ...S, ...over }));
    const month = (m = "2026-11", viewer = o.userId) => asUser(app, viewer, (c) => loadMonth(c, o.companyId, emp.userId, m, NOW)).then((d) => d!);
    const krank = (from: string, to: string, actor = emp.userId) => asUser(app, actor, (c) => createAbsence(c, actor, o.companyId, { type: "krank", from, to, note: "", userId: emp.userId }));

    it("neue Wochenstunden ändern freigegebene Monate nicht, andere schon", async () => {
      await settings(40);
      await manual(emp.userId, emp.userId);
      await approve(mgr.userId, emp.userId);
      const before = await month(), dec = await month("2026-12");
      await settings(20);
      const after = await month();
      expect(after.overview.days).toEqual(before.overview.days);
      expect(after.weeklyMinutes).toBe(2400);
      expect((await month("2026-12")).overview.sollMin).toBe(dec.overview.sollMin / 2);
      // Konto: Oktober (nicht freigegeben) rechnet neu, November bleibt
      const okt = (await month("2026-10")).overview;
      expect(after.overview.balanceMin).toBe(okt.balanceMin + before.overview.diffMin);
      await revoke(mgr.userId, emp.userId);
      expect((await month()).overview.sollMin).toBe(before.overview.sollMin / 2);
    });

    it("anderes Bundesland ändert freigegebene Monate nicht", async () => {
      await settings(40);
      await approve(mgr.userId, emp.userId, "2026-10");
      const before = await month("2026-10");
      await admin.query("update companies set state='BB' where id=$1", [o.companyId]); // 31.10. ist Feiertag
      await admin.query("insert into holiday_options(company_id,key,enabled) values ($1,'silvester',true)", [o.companyId]);
      expect((await month("2026-10")).overview).toEqual(before.overview);
    });

    it("Abwesenheit und Buchung im freigegebenen Monat gehen nicht, danach schon", async () => {
      await settings(40);
      const urlaub = await asUser(app, o.userId, (c) => createAbsence(c, o.userId, o.companyId, { type: "urlaub", from: "2026-11-23", to: "2026-11-24", note: "", userId: emp.userId }));
      const antrag = await asUser(app, emp.userId, (c) => createAbsence(c, emp.userId, o.companyId, { type: "urlaub", from: "2026-11-26", to: "2026-11-27", note: "" }));
      await approve(mgr.userId, emp.userId);
      expect(await fails(krank("2026-11-30", "2026-12-02"))).toBe("locked");
      expect(await fails(krank("2026-10-28", "2026-12-02"))).toBe("locked"); // auch wenn der Monat in der Mitte liegt
      expect(await fails(krank("2026-12-01", "2026-12-02"))).toBe("ok");
      const cancel = (id: string) => fails(asUser(app, o.userId, (c) => cancelAbsence(c, o.userId, o.companyId, id)));
      const decide = (yes: boolean) => fails(asUser(app, o.userId, (c) => decideAbsence(c, o.userId, o.companyId, antrag, yes, "zu spät")));
      expect(await cancel(urlaub)).toBe("locked");
      expect(await decide(true)).toBe("locked");
      expect(await decide(false)).toBe("ok"); // Ablehnen ändert nichts am Nachweis
      const buchen = (day: string) => fails(asUser(app, o.userId, (c) => addBooking(c, o.userId, o.companyId, emp.userId, { day, hours: -2, kind: "auszahlung", note: "" })));
      expect(await buchen("2026-11-30")).toBe("locked");
      expect(await buchen("2026-12-01")).toBe("ok");
    });

    it("Startsaldo und Beginn sind nach einer Freigabe fest", async () => {
      await settings(40);
      await approve(mgr.userId, emp.userId);
      expect(await fails(settings(40, { balanceStartHours: 5 }))).toBe("locked");
      expect(await fails(settings(40, { startDay: "2026-11-15" }))).toBe("locked");
      expect(await fails(settings(38))).toBe("ok");
    });

    it("ältere Freigaben bekommen ihren Stand beim Update", async () => {
      await settings(40);
      await approve(mgr.userId, emp.userId);
      const before = await month();
      await admin.query("alter table month_approvals disable trigger user");
      await admin.query("update month_approvals set basis = null");
      await admin.query("alter table month_approvals enable trigger user");
      expect(await fillBasis(admin)).toBe(1);
      expect(await fillBasis(admin)).toBe(0);
      await settings(10);
      expect((await month()).overview.days).toEqual(before.overview.days);
    });
  });
});
