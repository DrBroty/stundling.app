import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { addMember, app, closeDb, makeCompany, resetDb, setupDb } from "./helpers";
import { asUser } from "../src/lib/db";
import { closedBy, createClosure, deleteClosure, listClosures } from "../src/lib/closures";
import { createRule, weekGapCount } from "../src/lib/rules";
import { createLocation } from "../src/lib/plan";
import { overview } from "../src/lib/calc";
import { coverage } from "../src/lib/staffing";
import { getEmployment, saveEmployment, type EmploymentInput } from "../src/lib/employment";
import { getSettings } from "../src/lib/worktime";
import { AppError } from "../src/lib/service";

beforeAll(setupDb);
beforeEach(resetDb);
afterAll(closeDb);

const code = (p: Promise<unknown>) => p.then(() => "ok", (e) => (e instanceof AppError ? e.code : `ERR:${e.code ?? e.message}`));
const as = <T>(u: string, fn: Parameters<typeof asUser<T>>[2]) => asUser(app, u, fn);
const emp = (x: Partial<EmploymentInput> = {}): EmploymentInput => ({
  weeklyHours: 40, vacationDays: 30, carryover: 0, carryoverYear: 2027, balanceStartHours: 0, startDay: "2027-01-01", personnelNo: "", jobTitle: "",
  entryDate: "", qualification: "", springer: false, ...x,
});

describe("Schließ- und Teamtage", () => {
  it("Leitung legt an und löscht, Mitarbeiter sehen sie nur", async () => {
    const o = await makeCompany("A");
    const e = await addMember(o.userId, o.companyId, "employee");
    await as(o.userId, (c) => createClosure(c, o.userId, o.companyId, { kind: "schliesstag", name: "Sommer", from: "2027-08-02", to: "2027-08-13", locationId: null }));
    expect(await code(as(e.userId, (c) => createClosure(c, e.userId, o.companyId, { kind: "teamtag", name: "X", from: "2027-08-02", to: "2027-08-02", locationId: null })))).toBe("forbidden");
    const list = await as(e.userId, (c) => listClosures(c, o.companyId, "2027-08-01", "2027-08-31"));
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ name: "Sommer", from: "2027-08-02", to: "2027-08-13", kind: "schliesstag" });
    await as(e.userId, (c) => deleteClosure(c, e.userId, o.companyId, list[0].id)).catch(() => {});
    expect(await as(o.userId, (c) => listClosures(c, o.companyId, "2027-08-01", "2027-08-31"))).toHaveLength(1);
    await as(o.userId, (c) => deleteClosure(c, o.userId, o.companyId, list[0].id));
    expect(await as(o.userId, (c) => listClosures(c, o.companyId, "2027-08-01", "2027-08-31"))).toHaveLength(0);
  });

  it("Eingaben und Mandantentrennung", async () => {
    const o = await makeCompany("A");
    const b = await makeCompany("B");
    const mk = (x: Partial<Parameters<typeof createClosure>[3]> = {}) =>
      code(as(o.userId, (c) => createClosure(c, o.userId, o.companyId, { kind: "teamtag", name: "T", from: "2027-05-03", to: "2027-05-03", locationId: null, ...x })));
    expect(await mk({ name: "" })).toBe("invalid");
    expect(await mk({ to: "2027-05-01" })).toBe("invalid");
    expect(await mk({ to: "2027-09-01" })).toBe("invalid");
    expect(await mk({ kind: "quatsch" as "teamtag" })).toBe("invalid");
    await as(b.userId, (c) => createLocation(c, b.companyId, "Fremd"));
    const loc = (await as(b.userId, (c) => c.query("select id from locations"))).rows[0].id;
    expect(await mk({ locationId: loc })).toBe("invalid"); // Standort einer fremden Firma
    await as(o.userId, (c) => createClosure(c, o.userId, o.companyId, { kind: "teamtag", name: "T", from: "2027-05-03", to: "2027-05-03", locationId: null }));
    expect(await as(b.userId, (c) => listClosures(c, o.companyId, "2027-01-01", "2027-12-31"))).toHaveLength(0);
  });

  it("an Schließtagen gilt keine Mindestbesetzung", async () => {
    const o = await makeCompany("A");
    await as(o.userId, (c) => createRule(c, o.userId, o.companyId, { name: "Krippe", locationId: null, children: 8, ratio: 4, from: "07:00", to: "09:00", weekdays: [1, 2, 3, 4, 5], minQualified: 0 }));
    await as(o.userId, (c) => createClosure(c, o.userId, o.companyId, { kind: "schliesstag", name: "Brückentag", from: "2027-05-04", to: "2027-05-04", locationId: null }));
    // Mo 3.5. = 4 Lücken-Abschnitte? nur prüfen: Di 4.5. zählt nicht
    const n = await as(o.userId, (c) => weekGapCount(c, o.companyId, "2027-05-03"));
    const closed = await as(o.userId, async (c) => {
      const cl = await listClosures(c, o.companyId, "2027-05-03", "2027-05-09");
      return (loc: string | null, day: string) => closedBy(cl, loc, day)?.name ?? null;
    });
    const rule = { id: "r", name: "Krippe", locationId: null, children: 8, ratio: 4, from: "07:00", to: "09:00", weekdays: [1, 2, 3, 4, 5], minQualified: 0 };
    const ctx = { qualified: new Set<string>(), absent: new Set<string>() };
    expect(coverage(rule, "2027-05-04", [], { ...ctx, closed })).toMatchObject({ applies: false, ok: true, closedBy: "Brückentag" });
    expect(coverage(rule, "2027-05-03", [], { ...ctx, closed }).ok).toBe(false);
    expect(n).toBe(4); // Mo, Mi, Do, Fr je eine Lücke (Di entfällt)
  });
});

describe("Verfügungszeit", () => {
  it("zählt an Tagen mit Soll zum Ist, nicht an Feiertagen", () => {
    const o = overview({
      month: { first: "2027-05-01", last: "2027-05-09" }, entries: [], now: new Date("2027-06-01T10:00:00Z"),
      settings: { weeklyMinutes: 2400, balanceStartMinutes: 0, startDay: "2027-01-01", prepMinutes: 150 },
      freeDays: new Map([["2027-05-06", "Frei"]]),
    });
    const by = Object.fromEntries(o.days.map((d) => [d.day, d]));
    expect(by["2027-05-03"].istMin).toBe(30); // 150 / 5
    expect(by["2027-05-03"].prepMin).toBe(30);
    expect(by["2027-05-06"].istMin).toBe(0); // frei
    expect(by["2027-05-08"].istMin).toBe(0); // Samstag
    expect(o.istMin).toBe(4 * 30);
  });

  it("wird gespeichert, geprüft und gelesen; Mitarbeiter ändert nichts", async () => {
    const o = await makeCompany("A");
    const e = await addMember(o.userId, o.companyId, "employee");
    await as(o.userId, (c) => saveEmployment(c, o.userId, o.companyId, e.userId, emp({ prepMinutes: 150 })));
    expect((await as(o.userId, (c) => getEmployment(c, o.companyId, e.userId, 2027)))?.prepMinutes).toBe(150);
    expect((await as(e.userId, (c) => getSettings(c, o.companyId, e.userId)))?.prepMinutes).toBe(150);
    await as(o.userId, (c) => saveEmployment(c, o.userId, o.companyId, e.userId, emp())); // undefined = unverändert
    expect((await as(o.userId, (c) => getEmployment(c, o.companyId, e.userId, 2027)))?.prepMinutes).toBe(150);
    expect(await code(as(o.userId, (c) => saveEmployment(c, o.userId, o.companyId, e.userId, emp({ prepMinutes: 5000 }))))).toBe("invalid");
    expect(await code(as(e.userId, (c) => saveEmployment(c, e.userId, o.companyId, e.userId, emp({ prepMinutes: 0 }))))).toBe("forbidden");
  });
});
