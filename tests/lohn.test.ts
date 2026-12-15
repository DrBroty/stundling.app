import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { addMember, app, closeDb, makeCompany, resetDb, setupDb } from "./helpers";
import { asUser } from "../src/lib/db";
import { DEFAULT_RULES, getPay, getRules, grossCents, listPay, minijobMonthLimitCents, minijobYearLimitCents, savePay, saveRules } from "../src/lib/pay";
import { costRows, costsCsv } from "../src/lib/costs";
import { listMembers, AppError } from "../src/lib/service";
import { loadMonth } from "../src/lib/worktime";

beforeAll(setupDb);
beforeEach(resetDb);
afterAll(closeDb);

const code = (p: Promise<unknown>) => p.then(() => "ok", (e) => (e instanceof AppError ? e.code : `ERR:${e.code ?? e.message}`));
const as = <T>(u: string, fn: Parameters<typeof asUser<T>>[2]) => asUser(app, u, fn);
const none = { nightMin: 0, sundayMin: 0, holidayMin: 0, sundayHolidayMin: 0 };

describe("Lohn rechnen", () => {
  it("Minijob-Grenze folgt dem Mindestlohn", () => {
    expect(minijobMonthLimitCents(2026)).toBe(60300);
    expect(minijobYearLimitCents(2026)).toBe(723600);
    expect(minijobMonthLimitCents(2027)).toBe(63300);
  });

  it("Grundlohn und Zuschläge", () => {
    const pay = { hourlyCents: 1500, minijob: false };
    expect(grossCents(600, none, pay, DEFAULT_RULES)).toEqual({ base: 15000, extra: 0, total: 15000 });
    // 2 Std Nacht (25 %) + 4 Std Sonntag (50 %) bei 15 €/Std: 7,50 + 30,00
    const g = grossCents(600, { ...none, nightMin: 120, sundayMin: 240 }, pay, DEFAULT_RULES);
    expect(g.extra).toBe(3750);
  });

  it("Sonntag und Feiertag zugleich: nur der höhere Satz", () => {
    const pay = { hourlyCents: 1000, minijob: false };
    // 60 Min sind Sonntag und Feiertag: 125 % von 10 €/Std / 60 Min → 12,50 €
    const g = grossCents(60, { nightMin: 0, sundayMin: 60, holidayMin: 60, sundayHolidayMin: 60 }, pay, DEFAULT_RULES);
    expect(g.extra).toBe(1250);
  });
});

describe("Lohn speichern (RLS)", () => {
  it("Leitung speichert, Mitarbeiter sehen und ändern nichts", async () => {
    const o = await makeCompany("A");
    const e = await addMember(o.userId, o.companyId, "employee");
    await as(o.userId, (c) => savePay(c, o.userId, o.companyId, e.userId, { hourlyEuro: 15.5, minijob: true }));
    expect(await as(o.userId, (c) => getPay(c, o.companyId, e.userId))).toEqual({ hourlyCents: 1550, minijob: true });
    expect(await code(as(e.userId, (c) => savePay(c, e.userId, o.companyId, e.userId, { hourlyEuro: 99, minijob: false })))).toBe("forbidden");
    expect((await as(e.userId, (c) => listPay(c, o.companyId))).size).toBe(0);
    expect(await code(as(e.userId, (c) => saveRules(c, e.userId, o.companyId, DEFAULT_RULES)))).toBe("forbidden");
  });

  it("Eingaben prüfen", async () => {
    const o = await makeCompany("A");
    expect(await code(as(o.userId, (c) => savePay(c, o.userId, o.companyId, o.userId, { hourlyEuro: -1, minijob: false })))).toBe("invalid");
    expect(await code(as(o.userId, (c) => savePay(c, o.userId, o.companyId, o.userId, { hourlyEuro: 5000, minijob: false })))).toBe("invalid");
    expect(await code(as(o.userId, (c) => saveRules(c, o.userId, o.companyId, { ...DEFAULT_RULES, nightPct: 1.5 })))).toBe("invalid");
    await as(o.userId, (c) => saveRules(c, o.userId, o.companyId, { nightPct: 20, sundayPct: 40, holidayPct: 100 }));
    expect(await as(o.userId, (c) => getRules(c, o.companyId))).toEqual({ nightPct: 20, sundayPct: 40, holidayPct: 100 });
  });

  it("Firmen sehen die Löhne der anderen nicht", async () => {
    const a = await makeCompany("A");
    const b = await makeCompany("B");
    await as(a.userId, (c) => savePay(c, a.userId, a.companyId, a.userId, { hourlyEuro: 20, minijob: false }));
    expect((await as(b.userId, (c) => listPay(c, a.companyId))).size).toBe(0);
    expect(await code(as(b.userId, (c) => savePay(c, b.userId, a.companyId, a.userId, { hourlyEuro: 1, minijob: false })))).toBe("forbidden");
    expect(await getPay(app, b.companyId, b.userId)).toEqual({ hourlyCents: 0, minijob: false });
  });
});

describe("Personalkosten", () => {
  it("rechnet je Person und exportiert CSV", async () => {
    const o = await makeCompany("A");
    const e = await addMember(o.userId, o.companyId, "employee");
    await as(o.userId, (c) => savePay(c, o.userId, o.companyId, e.userId, { hourlyEuro: 12, minijob: true }));
    const now = new Date("2027-03-15T10:00:00Z");
    const rows = await as(o.userId, async (c) => costRows(c, o.companyId, await listMembers(c, o.companyId), "2027-02", now, loadMonth));
    expect(rows).toHaveLength(2);
    const r = rows.find((x) => x.person.userId === e.userId)!;
    expect(r.pay.minijob).toBe(true);
    expect(r.gross.total).toBe(0);
    expect(r.yearCents).toBe(0);
    expect(r.monthOver).toBe(false);
    const csv = costsCsv(rows, "2027-02");
    expect(csv).toContain("Minijob");
    expect(csv.split("\r\n").filter(Boolean)).toHaveLength(3);
  });
});
