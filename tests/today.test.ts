import { describe, expect, it } from "bun:test";
import { axis, coversShift, hourOn, netOn, shareOf } from "../src/lib/today";
import { zonedToUtc } from "../src/lib/time";

const at = (day: string, t: string) => zonedToUtc(day, t)!;
const day = { from: at("2026-12-22", "00:00"), to: at("2026-12-23", "00:00") };

describe("Heute im Betrieb", () => {
  it("Zeitstrahl: gestern Begonnenes liegt bei 0, morgen Endendes bei 24", () => {
    expect(hourOn(at("2026-12-21", "22:00"), day)).toBe(0);
    expect(hourOn(at("2026-12-22", "06:30"), day)).toBe(6.5);
    expect(hourOn(at("2026-12-23", "06:00"), day)).toBe(24);
  });
  it("Zeitstrahl ist so breit wie nötig", () => {
    expect(axis([])).toEqual({ start: 8, end: 18, ticks: [8, 10, 12, 14, 16, 18] });
    expect(axis([5.75, 14])).toMatchObject({ start: 4, end: 18 });
    expect(axis([0, 6, 22, 24])).toEqual({ start: 0, end: 24, ticks: [0, 3, 6, 9, 12, 15, 18, 21, 24] });
    for (const lo of [0, 1, 5, 7.5, 12]) for (const hi of [13, 18.2, 20, 23.9, 24]) {
      const a = axis([lo, hi]);
      expect(a.start <= lo && a.end >= hi && a.end <= 24 && a.ticks.at(-1) === a.end).toBe(true);
    }
  });
  it("Nachtschicht zählt nur mit ihrem Anteil von heute", () => {
    const s = at("2026-12-21", "22:00"), e = at("2026-12-22", "06:00");
    expect(shareOf(s, e, day)).toBe(0.75);
    expect(shareOf(e, at("2026-12-22", "14:00"), day)).toBe(1);
    expect(netOn({ startedAt: s, endedAt: e, breakSeconds: 0, breakStartedAt: null }, e, day)).toBe(6 * 3600);
    expect(netOn({ startedAt: s, endedAt: null, breakSeconds: 0, breakStartedAt: null }, at("2026-12-22", "02:00"), day)).toBe(2 * 3600);
  });
  it("die Nachtschicht von gestern gilt nicht als Beginn der Spätschicht", () => {
    const late = { startsAt: at("2026-12-22", "14:00"), endsAt: at("2026-12-22", "22:00") };
    expect(coversShift({ startedAt: at("2026-12-21", "22:00"), endedAt: at("2026-12-22", "06:00") }, late)).toBe(false);
    expect(coversShift({ startedAt: at("2026-12-22", "13:50"), endedAt: null }, late)).toBe(true);
  });
});
