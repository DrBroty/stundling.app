import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { admin, addMember, app, closeDb, makeCompany, resetDb, setupDb } from "./helpers";
import { asUser } from "../src/lib/db";
import { createRule, deleteRule, listRules, listStaffInfo, type RuleInput } from "../src/lib/rules";
import { createLocation } from "../src/lib/plan";
import { saveEmployment, type EmploymentInput } from "../src/lib/employment";
import { AppError } from "../src/lib/service";

beforeAll(setupDb);
beforeEach(resetDb);
afterAll(closeDb);

const code = (p: Promise<unknown>) => p.then(() => "ok", (e) => (e instanceof AppError ? e.code : `ERR:${e.code ?? e.message}`));
const rule = (x: Partial<RuleInput> = {}): RuleInput => ({ name: "Krippe", locationId: null, children: 12, ratio: 4, from: "07:00", to: "16:00", weekdays: [1, 2, 3, 4, 5], minQualified: 1, ...x });
const emp = (x: Partial<EmploymentInput> = {}): EmploymentInput => ({
  weeklyHours: 39, vacationDays: 30, carryover: 0, carryoverYear: 2027, balanceStartHours: 0, startDay: "2026-01-01", personnelNo: "", jobTitle: "",
  entryDate: "", qualification: "", springer: false, ...x,
});
const as = <T>(u: string, fn: Parameters<typeof asUser<T>>[2]) => asUser(app, u, fn);

describe("Mindestbesetzung", () => {
  it("Leitung legt Regeln an und löscht sie, Mitarbeiter nicht", async () => {
    const o = await makeCompany("A");
    const m = await addMember(o.userId, o.companyId, "manager");
    const e = await addMember(o.userId, o.companyId, "employee");
    await as(m.userId, (c) => createRule(c, m.userId, o.companyId, rule()));
    expect(await as(o.userId, (c) => listRules(c, o.companyId))).toEqual([
      { id: expect.any(String), name: "Krippe", locationId: null, children: 12, ratio: 4, from: "07:00", to: "16:00", weekdays: [1, 2, 3, 4, 5], minQualified: 1 },
    ]);
    expect(await code(as(e.userId, (c) => createRule(c, e.userId, o.companyId, rule())))).toBe("forbidden");
    expect(await as(e.userId, (c) => listRules(c, o.companyId))).toHaveLength(0); // Mitarbeiter sehen keine Regeln
    const [r] = await as(m.userId, (c) => listRules(c, o.companyId));
    await as(e.userId, (c) => c.query("delete from staffing_rules")); // RLS: wirkungslos
    expect(await as(m.userId, (c) => listRules(c, o.companyId))).toHaveLength(1);
    await as(m.userId, (c) => deleteRule(c, m.userId, o.companyId, r.id));
    expect(await as(m.userId, (c) => listRules(c, o.companyId))).toHaveLength(0);
  });

  it("Eingaben werden geprüft", async () => {
    const o = await makeCompany("A");
    const t = (x: Partial<RuleInput>) => code(as(o.userId, (c) => createRule(c, o.userId, o.companyId, rule(x))));
    expect(await t({ name: " " })).toBe("invalid");
    expect(await t({ ratio: 0 })).toBe("invalid");
    expect(await t({ children: -1 })).toBe("invalid");
    expect(await t({ children: 1.5 })).toBe("invalid");
    expect(await t({ from: "16:00", to: "07:00" })).toBe("invalid");
    expect(await t({ from: "7:00" })).toBe("invalid");
    expect(await t({ weekdays: [] })).toBe("invalid");
    expect(await t({ weekdays: [7] })).toBe("invalid");
    expect(await t({ locationId: "00000000-0000-4000-8000-000000000000" })).toBe("invalid");
  });

  it("Standort aus fremder Firma wird abgelehnt, fremde Firma sieht nichts", async () => {
    const a = await makeCompany("A");
    const b = await makeCompany("B");
    await as(b.userId, (c) => createLocation(c, b.companyId, "Fremdhaus"));
    const loc = (await admin.query("select id from locations")).rows[0].id;
    expect(await code(as(a.userId, (c) => createRule(c, a.userId, a.companyId, rule({ locationId: loc }))))).toBe("invalid");
    await as(a.userId, (c) => createRule(c, a.userId, a.companyId, rule()));
    expect(await as(b.userId, (c) => listRules(c, a.companyId))).toHaveLength(0);
    expect(await code(as(b.userId, (c) => createRule(c, b.userId, a.companyId, rule())))).toBe("forbidden");
  });

  it("Qualifikation und Springer", async () => {
    const o = await makeCompany("A");
    const e = await addMember(o.userId, o.companyId, "employee");
    const f = await addMember(o.userId, o.companyId, "employee");
    await as(o.userId, (c) => saveEmployment(c, o.userId, o.companyId, e.userId, emp({ qualification: "fachkraft" })));
    await as(o.userId, (c) => saveEmployment(c, o.userId, o.companyId, f.userId, emp({ springer: true, qualification: "hilfskraft" })));
    const info = await as(o.userId, (c) => listStaffInfo(c, o.companyId));
    expect([...info.qualified]).toEqual([e.userId]);
    expect(info.springers).toEqual([f.userId]);
  });
});
