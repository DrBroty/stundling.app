import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { addMember, app, closeDb, makeCompany, resetDb, setupDb } from "./helpers";
import { asUser } from "../src/lib/db";
import { createTemplate, listShifts } from "../src/lib/plan";
import { applyPattern, createPattern, deletePattern, listPatterns } from "../src/lib/patterns";
import { createAbsence, decideAbsence } from "../src/lib/absence";
import { AppError } from "../src/lib/service";

beforeAll(setupDb);
beforeEach(resetDb);
afterAll(closeDb);

const code = (p: Promise<unknown>) => p.then(() => "ok", (e) => (e instanceof AppError ? e.code : `ERR:${e.code ?? e.message}`));
const as = <T>(u: string, fn: Parameters<typeof asUser<T>>[2]) => asUser(app, u, fn);

async function setup() {
  const o = await makeCompany("A");
  const e = await addMember(o.userId, o.companyId, "employee");
  await as(o.userId, (c) => createTemplate(c, o.companyId, { name: "Früh", start: "06:00", end: "14:00", breakMinutes: 30, locationId: null }));
  await as(o.userId, (c) => createTemplate(c, o.companyId, { name: "Spät", start: "14:00", end: "22:00", breakMinutes: 30, locationId: null }));
  const t = await as(o.userId, (c) => c.query("select id, name from shift_templates"));
  const id = (n: string) => t.rows.find((r) => r.name === n).id as string;
  return { o, e, f: id("Früh"), s: id("Spät") };
}

describe("Schichtmodelle", () => {
  it("legt Muster an, wendet es an und wiederholt es", async () => {
    const { o, e, f, s } = await setup();
    await as(o.userId, (c) => createPattern(c, o.companyId, { name: "Wechsel", days: [f, f, s, s, null, null, null] }));
    const [p] = await as(o.userId, (c) => listPatterns(c, o.companyId));
    expect(p.days).toEqual([f, f, s, s, null, null, null]);
    const r = await as(o.userId, (c) => applyPattern(c, o.userId, o.companyId, p.id, e.userId, "2027-03-01", 2));
    expect(r).toEqual({ created: 8, skippedOverlap: 0, skippedAbsence: 0 });
    const sh = await as(o.userId, (c) => listShifts(c, o.companyId, "2027-03-01", 14));
    expect(sh.map((x) => x.title)).toEqual(["Früh", "Früh", "Spät", "Spät", "Früh", "Früh", "Spät", "Spät"]);
    expect(sh.every((x) => !x.published && x.userId === e.userId)).toBe(true);
  });

  it("überspringt Überschneidungen und Abwesenheit", async () => {
    const { o, e, f } = await setup();
    await as(o.userId, (c) => createPattern(c, o.companyId, { name: "Täglich", days: [f] }));
    const [p] = await as(o.userId, (c) => listPatterns(c, o.companyId));
    await as(o.userId, (c) => applyPattern(c, o.userId, o.companyId, p.id, e.userId, "2027-03-01", 1));
    const again = await as(o.userId, (c) => applyPattern(c, o.userId, o.companyId, p.id, e.userId, "2027-03-01", 1));
    expect(again).toEqual({ created: 0, skippedOverlap: 7, skippedAbsence: 0 });
    const a = await as(e.userId, (c) => createAbsence(c, e.userId, o.companyId, { type: "urlaub", from: "2027-03-08", to: "2027-03-09", note: "" }));
    await as(o.userId, (c) => decideAbsence(c, o.userId, o.companyId, a, true, ""));
    const r = await as(o.userId, (c) => applyPattern(c, o.userId, o.companyId, p.id, e.userId, "2027-03-08", 1));
    expect(r.skippedAbsence).toBe(2);
    expect(r.created).toBe(5);
  });

  it("Rechte, Eingaben und Mandantentrennung", async () => {
    const { o, e, f } = await setup();
    expect(await code(as(e.userId, (c) => createPattern(c, o.companyId, { name: "X", days: [f] })))).toBe("forbidden");
    expect(await code(as(o.userId, (c) => createPattern(c, o.companyId, { name: "X", days: [null] })))).toBe("invalid");
    expect(await code(as(o.userId, (c) => createPattern(c, o.companyId, { name: "", days: [f] })))).toBe("invalid");
    await as(o.userId, (c) => createPattern(c, o.companyId, { name: "M", days: [f] }));
    expect(await code(as(o.userId, (c) => createPattern(c, o.companyId, { name: "M", days: [f] })))).toBe("invalid");
    const [p] = await as(o.userId, (c) => listPatterns(c, o.companyId));
    expect(await as(e.userId, (c) => listPatterns(c, o.companyId))).toHaveLength(0);
    // fremde Firma
    const b = await makeCompany("B");
    expect(await code(as(b.userId, (c) => createPattern(c, b.companyId, { name: "Fremd", days: [f] })))).toBe("invalid");
    expect(await as(b.userId, (c) => listPatterns(c, o.companyId))).toHaveLength(0);
    expect(await code(as(b.userId, (c) => applyPattern(c, b.userId, o.companyId, p.id, b.userId, "2027-03-01", 1)))).toBe("forbidden");
    // Vorlage in Benutzung ist nicht löschbar
    const { deleteTemplate } = await import("../src/lib/plan");
    expect(await code(as(o.userId, (c) => deleteTemplate(c, o.companyId, f)))).toBe("invalid");
    await as(o.userId, (c) => deletePattern(c, o.companyId, p.id));
    expect(await code(as(o.userId, (c) => deleteTemplate(c, o.companyId, f)))).toBe("ok");
  });
});
