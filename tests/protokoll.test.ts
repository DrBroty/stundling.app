import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { admin, addMember, app, closeDb, makeCompany, resetDb, setupDb } from "./helpers";
import { asUser } from "../src/lib/db";
import { cancelEntry, correctEntry, createManualEntry, listCompanyAudit, loadMonth, verifyAudit } from "../src/lib/worktime";

beforeAll(setupDb);
beforeEach(resetDb);
afterAll(closeDb);

const NOW = new Date("2026-12-10T10:00:00Z");
const input = (day: string, start: string, end: string, breakMinutes = 30) => ({ day, start, end, breakMinutes, note: "", reason: "vergessen zu stempeln" });
const as = <T>(u: string, fn: Parameters<typeof asUser<T>>[2]) => asUser(app, u, fn);

describe("Änderungsprotokoll mit Prüfkette", () => {
  it("Kette bleibt über mehrere Personen und Aktionen lückenlos", async () => {
    const o = await makeCompany("A");
    const e = await addMember(o.userId, o.companyId, "employee");
    const id = await as(e.userId, (c) => createManualEntry(c, e.userId, o.companyId, e.userId, input("2026-12-01", "08:00", "16:00"), NOW));
    await as(o.userId, (c) => correctEntry(c, o.userId, id, { ...input("2026-12-01", "08:00", "17:00"), reason: "Ende war später" }, NOW));
    await as(e.userId, (c) => cancelEntry(c, e.userId, id, "doppelt erfasst"));
    expect(await as(o.userId, (c) => verifyAudit(c, o.companyId))).toEqual({ total: 3, broken: 0 });
    const rows = await as(o.userId, (c) => listCompanyAudit(c, o.companyId, "2026-12"));
    expect(rows.map((r) => r.action)).toEqual(["storno", "korrektur", "nachtrag"]); // neueste zuerst
    expect(rows[2].userName).toContain("Person");
    expect(rows[1].actorName).toContain("Inhaber");
  });

  it("Veränderung, Entfernen oder Einfügen wird erkannt", async () => {
    const o = await makeCompany("A");
    for (const d of ["01", "02", "03"]) await as(o.userId, (c) => createManualEntry(c, o.userId, o.companyId, o.userId, input(`2026-12-${d}`, "08:00", "12:00", 0), NOW));
    expect(await as(o.userId, (c) => verifyAudit(c, o.companyId))).toEqual({ total: 3, broken: 0 });
    // Grund umschreiben (nur mit Eigentümer-Rechten möglich)
    await admin.query("update work_audit set reason='ganz anders' where seq = (select min(seq) from work_audit)");
    const r1 = await as(o.userId, (c) => verifyAudit(c, o.companyId));
    expect(r1.total).toBe(3);
    expect(r1.broken).toBeGreaterThan(0);
  });

  it("Eintrag in der Mitte entfernt: Kette bricht", async () => {
    const o = await makeCompany("A");
    for (const d of ["01", "02", "03"]) await as(o.userId, (c) => createManualEntry(c, o.userId, o.companyId, o.userId, input(`2026-12-${d}`, "08:00", "12:00", 0), NOW));
    await admin.query("delete from work_audit where seq = (select seq from work_audit order by seq offset 1 limit 1)");
    expect((await as(o.userId, (c) => verifyAudit(c, o.companyId))).broken).toBeGreaterThan(0);
  });

  it("Ketten sind je Firma getrennt, Fremde sehen nichts, App-Rolle kann nicht ändern", async () => {
    const a = await makeCompany("A");
    const b = await makeCompany("B");
    await as(a.userId, (c) => createManualEntry(c, a.userId, a.companyId, a.userId, input("2026-12-01", "08:00", "12:00", 0), NOW));
    await as(b.userId, (c) => createManualEntry(c, b.userId, b.companyId, b.userId, input("2026-12-01", "08:00", "12:00", 0), NOW));
    expect(await as(a.userId, (c) => verifyAudit(c, a.companyId))).toEqual({ total: 1, broken: 0 });
    expect(await as(b.userId, (c) => verifyAudit(c, a.companyId))).toEqual({ total: 0, broken: 0 });
    expect(await as(b.userId, (c) => listCompanyAudit(c, a.companyId, "2026-12"))).toHaveLength(0);
    const firstHashes = (await admin.query("select prev_hash from work_audit order by seq")).rows.map((r) => r.prev_hash);
    expect(firstHashes).toEqual(["", ""]); // jede Firma beginnt eine eigene Kette
    await expect(as(a.userId, (c) => c.query("update work_audit set reason='x'"))).rejects.toThrow();
    await expect(as(a.userId, (c) => c.query("delete from work_audit"))).rejects.toThrow();
  });
});

describe("Arbeitszeitgesetz im Monat", () => {
  it("Monatsdaten enthalten Verstöße und Zuschlagsstunden", async () => {
    const o = await makeCompany("A");
    await admin.query("insert into member_settings(company_id,user_id,start_date) values ($1,$2,'2026-01-01') on conflict (company_id,user_id) do update set start_date='2026-01-01'", [o.companyId, o.userId]);
    // Mo 2.11.: 11 Std ohne ausreichende Pause, danach Sonntag 8.11. Nachtdienst
    await as(o.userId, (c) => createManualEntry(c, o.userId, o.companyId, o.userId, input("2026-11-02", "07:00", "18:00", 15), NOW));
    await as(o.userId, (c) => createManualEntry(c, o.userId, o.companyId, o.userId, input("2026-11-03", "04:00", "09:00", 0), NOW)); // nur 9 Std Ruhe
    const d = (await as(o.userId, (c) => loadMonth(c, o.companyId, o.userId, "2026-11", NOW)))!;
    const rules = d.findings.map((f) => `${f.day} ${f.rule}`);
    expect(rules).toContain("2026-11-02 Tagesarbeitszeit");
    expect(rules).toContain("2026-11-02 Pause");
    expect(rules).toContain("2026-11-03 Ruhezeit");
    expect(d.findings.find((f) => f.rule === "Ruhezeit")!.severity).toBe("verstoss");
    expect(d.surcharge.nightMin).toBe(120); // 4–6 Uhr am 3.11.
  });
  it("Jugendliche (Geburtsdatum) werden strenger geprüft", async () => {
    const o = await makeCompany("A");
    const e = await addMember(o.userId, o.companyId, "employee");
    await admin.query("update users set birthday='2010-01-01' where id=$1", [e.userId]);
    await as(o.userId, (c) => createManualEntry(c, o.userId, o.companyId, e.userId, input("2026-11-02", "08:00", "17:30", 60), NOW)); // 8,5 Std
    const d = (await as(o.userId, (c) => loadMonth(c, o.companyId, e.userId, "2026-11", NOW)))!;
    expect(d.findings.map((f) => f.rule)).toContain("Tagesarbeitszeit");
    expect(d.findings.find((f) => f.rule === "Tagesarbeitszeit")!.severity).toBe("verstoss");
  });
});
