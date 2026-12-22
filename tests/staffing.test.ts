import { describe, expect, it } from "bun:test";
import { coverage, freeSpringers, requiredStaff, type Rule, type StaffShift } from "../src/lib/staffing";
import { closedBy, type Closure } from "../src/lib/closures";
import { zonedToUtc } from "../src/lib/time";

const D = "2026-03-02"; // Montag
const at = (t: string, day = D) => zonedToUtc(day, t)!;
const sh = (userId: string | null, a: string, b: string, locationId: string | null = null): StaffShift => ({ userId, start: at(a), end: at(b), locationId });
const rule = (x: Partial<Rule> = {}): Rule => ({ id: "r", name: "Gruppe", locationId: null, children: 20, ratio: 10, from: "07:00", to: "16:00", weekdays: [1, 2, 3, 4, 5], minQualified: 0, ...x });
const ctx = (q: string[] = [], absent: string[] = []) => ({ qualified: new Set(q), absent: new Set(absent) });

describe("Betreuungsschlüssel", () => {
  it("Bedarf wird aufgerundet", () => {
    expect(requiredStaff(20, 10)).toBe(2);
    expect(requiredStaff(21, 10)).toBe(3);
    expect(requiredStaff(0, 10)).toBe(0);
    expect(requiredStaff(9, 4)).toBe(3);
  });
  it("ausreichend besetzt: keine Lücke", () => {
    const c = coverage(rule(), D, [sh("a", "07:00", "16:00"), sh("b", "07:00", "16:00")], ctx());
    expect(c).toMatchObject({ applies: true, need: 2, ok: true, gaps: [] });
  });
  it("Lücke am Rand: gleiche Schritte werden zusammengefasst", () => {
    const c = coverage(rule(), D, [sh("a", "07:00", "16:00"), sh("b", "08:00", "15:00")], ctx());
    expect(c.ok).toBe(false);
    expect(c.gaps).toEqual([
      { from: "07:00", to: "08:00", have: 1, need: 2, qualHave: 0, qualNeed: 0 },
      { from: "15:00", to: "16:00", have: 1, need: 2, qualHave: 0, qualNeed: 0 },
    ]);
  });
  it("Offene Schichten und Abwesende zählen nicht, Schicht muss den Schritt ganz abdecken", () => {
    expect(coverage(rule(), D, [sh("a", "07:00", "16:00"), sh(null, "07:00", "16:00")], ctx()).ok).toBe(false);
    expect(coverage(rule(), D, [sh("a", "07:00", "16:00"), sh("b", "07:00", "16:00")], ctx([], ["b"])).gaps).toHaveLength(1);
    const c = coverage(rule({ from: "07:00", to: "08:00" }), D, [sh("a", "07:00", "08:00"), sh("b", "07:10", "08:00")], ctx());
    expect(c.gaps).toEqual([{ from: "07:00", to: "07:10", have: 1, need: 2, qualHave: 0, qualNeed: 0 }]);
  });
  it("Fachkraftquote", () => {
    const shifts = [sh("a", "07:00", "16:00"), sh("b", "07:00", "16:00")];
    expect(coverage(rule({ minQualified: 1 }), D, shifts, ctx(["a"])).ok).toBe(true);
    const c = coverage(rule({ minQualified: 1 }), D, shifts, ctx());
    expect(c.gaps[0]).toMatchObject({ have: 2, need: 2, qualHave: 0, qualNeed: 1 });
  });
  it("Standort und Wochentag", () => {
    const r = rule({ locationId: "L1" });
    expect(coverage(r, D, [sh("a", "07:00", "16:00", "L2"), sh("b", "07:00", "16:00", "L2")], ctx()).ok).toBe(false);
    expect(coverage(r, D, [sh("a", "07:00", "16:00", "L1"), sh("b", "07:00", "16:00", "L1")], ctx()).ok).toBe(true);
    expect(coverage(rule(), "2026-03-07", [], ctx())).toMatchObject({ applies: false, ok: true });
  });
  it("Springer: frei, nicht abwesend, ohne überlappende Schicht", () => {
    const shifts = [sh("s1", "07:00", "12:00"), sh("s2", "12:00", "16:00")];
    expect(freeSpringers(D, { from: "07:00", to: "08:00" }, shifts, ["s1", "s2", "s3"], new Set())).toEqual(["s2", "s3"]);
    expect(freeSpringers(D, { from: "07:00", to: "08:00" }, shifts, ["s1", "s2", "s3"], new Set(["s3"]))).toEqual(["s2"]);
    expect(freeSpringers(D, { from: "11:30", to: "12:30" }, shifts, ["s1", "s2"], new Set())).toEqual([]);
  });
  it("Viertelstunden: Übergabe um :15 ist keine Lücke, nach dem Ende der Regel wird nicht geprüft", () => {
    const two = [sh("a", "07:15", "12:15"), sh("b", "12:15", "16:15"), sh("c", "07:15", "16:15")];
    expect(coverage(rule({ from: "07:15", to: "16:15" }), D, two, ctx()).ok).toBe(true);
    expect(coverage(rule({ from: "07:00", to: "16:15" }), D, two, ctx()).gaps).toEqual([{ from: "07:00", to: "07:15", have: 0, need: 2, qualHave: 0, qualNeed: 0 }]);
    expect(coverage(rule({ from: "12:00", to: "12:45", children: 10 }), D, [sh("a", "08:00", "12:15"), sh("b", "12:15", "12:45")], ctx()).ok).toBe(true);
  });
  it("Nachtschicht vom Vortag zählt am Morgen", () => {
    const night: StaffShift = { userId: "n", start: at("22:00", "2026-03-01"), end: at("06:00"), locationId: null };
    expect(coverage(rule({ from: "00:00", to: "06:00", children: 10 }), D, [night], ctx()).ok).toBe(true);
    expect(coverage(rule({ from: "00:00", to: "07:00", children: 10 }), D, [night], ctx()).gaps).toMatchObject([{ from: "06:00", to: "07:00" }]);
  });
  it("Schließung eines Standorts hebt die firmenweite Regel nicht auf", () => {
    const one: Closure = { id: "1", locationId: "L1", kind: "schliesstag", name: "Umbau", from: D, to: D }, all: Closure = { ...one, id: "2", locationId: null, name: "Ferien" };
    expect(closedBy([one], null, D)).toBeNull();
    expect(closedBy([one], "L2", D)).toBeNull();
    expect(closedBy([one], "L1", D)?.name).toBe("Umbau");
    for (const l of [null, "L1", "L2"]) expect(closedBy([all], l, D)?.name).toBe("Ferien");
  });
});
