import { describe, expect, it } from "bun:test";
import { zonedSpan } from "../src/lib/time";
import { times } from "../src/lib/plan";

const hours = (x: { s: Date; e: Date } | null) => (x!.e.getTime() - x!.s.getTime()) / 3600_000;

describe("Nachtschicht über die Zeitumstellung", () => {
  it("Ende bleibt die eingegebene Uhrzeit, die Dauer passt sich an", () => {
    expect(hours(zonedSpan("2026-10-24", "22:00", "06:00"))).toBe(9); // eine Stunde mehr
    expect(hours(zonedSpan("2027-03-27", "22:00", "06:00"))).toBe(7); // eine Stunde weniger
    expect(hours(zonedSpan("2026-12-01", "22:00", "06:00"))).toBe(8);
    expect(hours(times("2027-03-27", "22:00", "06:00", 30))).toBe(7);
  });
  it("normale Tage und ungültige Eingaben", () => {
    expect(hours(zonedSpan("2026-12-01", "08:00", "16:30"))).toBe(8.5);
    expect(zonedSpan("2026-02-31", "08:00", "16:30")).toBeNull();
    expect(zonedSpan("2026-12-01", "08:00", "25:00")).toBeNull();
  });
});
