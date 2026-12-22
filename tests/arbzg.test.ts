import { describe, expect, it } from "bun:test";
import { ageOn, checkRules, surchargeMinutes, type Seg } from "../src/lib/arbzg";
import { zonedToUtc } from "../src/lib/time";

const at = (day: string, t: string) => zonedToUtc(day, t)!;
const seg = (day: string, a: string, b: string, br = 0, endDay = day): Seg => ({ start: at(day, a), end: at(endDay, b), breakSeconds: br * 60 });
const none = new Map<string, string>();
const rules = (segs: Seg[], more: Partial<Parameters<typeof checkRules>[0]> = {}) => checkRules({ segs, holidays: none, ...more }).map((f) => `${f.day} ${f.rule} ${f.severity}`);

describe("Arbeitszeitgesetz", () => {
  it("normaler Tag ohne Befund", () => {
    expect(rules([seg("2026-03-02", "08:00", "16:30", 30)])).toEqual([]);
  });
  it("mehr als 10 Stunden ist ein Verstoß, 8–10 nur ein Hinweis", () => {
    expect(rules([seg("2026-03-02", "07:00", "19:00", 60)])).toEqual(["2026-03-02 Tagesarbeitszeit verstoss"]); // 11 h
    expect(rules([seg("2026-03-02", "08:00", "18:00", 60)])).toEqual(["2026-03-02 Tagesarbeitszeit hinweis"]); // 9 h
  });
  it("Pausen: über 6 Std 30 Min, über 9 Std 45 Min; Lücken ab 15 Min zählen mit", () => {
    expect(rules([seg("2026-03-02", "08:00", "15:00", 0)])).toEqual(["2026-03-02 Pause verstoss"]);
    expect(rules([seg("2026-03-02", "08:00", "14:00", 0)])).toEqual([]); // genau 6 Std
    expect(rules([seg("2026-03-02", "08:00", "17:50", 30)])).toEqual(["2026-03-02 Pause verstoss", "2026-03-02 Tagesarbeitszeit hinweis"].sort()); // 9h20 mit 30 Min
    expect(rules([seg("2026-03-02", "08:00", "12:00"), seg("2026-03-02", "12:30", "16:30")])).toEqual([]); // 30 Min Lücke
    expect(rules([seg("2026-03-02", "08:00", "12:00"), seg("2026-03-02", "12:05", "16:30")])).toEqual(["2026-03-02 Pause verstoss", "2026-03-02 Tagesarbeitszeit hinweis"]); // 5 Min Lücke zählt nicht
  });
  it("Ruhezeit 11 Std zwischen Arbeitstagen, auch bei Nachtdienst über Mitternacht", () => {
    expect(rules([seg("2026-03-02", "08:00", "16:00", 30), seg("2026-03-03", "08:00", "16:00", 30)])).toEqual([]);
    expect(rules([seg("2026-03-02", "14:00", "22:30", 30), seg("2026-03-03", "08:00", "12:00")])).toEqual(["2026-03-03 Ruhezeit verstoss"]); // 9,5 Std
    expect(rules([seg("2026-03-02", "22:00", "06:00", 30, "2026-03-03"), seg("2026-03-03", "14:00", "18:00")])).toEqual(["2026-03-03 Ruhezeit verstoss"]); // 8 Std
  });
  it("Sonntag und Feiertag: Hinweis", () => {
    expect(rules([seg("2026-03-01", "08:00", "12:00")])).toEqual(["2026-03-01 Sonntagsarbeit hinweis"]);
    const h = new Map([["2026-04-03", "Karfreitag"]]);
    expect(checkRules({ segs: [seg("2026-04-03", "08:00", "12:00")], holidays: h }).map((f) => f.rule)).toEqual(["Feiertagsarbeit"]);
  });
  it("Bereich from/to schneidet Befunde ab", () => {
    const s = [seg("2026-03-02", "07:00", "19:00", 60), seg("2026-04-02", "07:00", "19:00", 60)];
    expect(rules(s, { from: "2026-04-01", to: "2026-04-30" })).toEqual(["2026-04-02 Tagesarbeitszeit verstoss"]);
  });
  it("Alter", () => {
    expect(ageOn("2008-03-10", "2026-03-09")).toBe(17);
    expect(ageOn("2008-03-10", "2026-03-10")).toBe(18);
  });
  it("Jugendliche: 8 Std, 12 Std Ruhe, Pausen, Zeitfenster, 40 Std", () => {
    const b = { birthday: "2010-06-01" };
    expect(rules([seg("2026-03-02", "08:00", "17:30", 60)], b)).toEqual(["2026-03-02 Tagesarbeitszeit verstoss"]); // 8,5 Std
    expect(rules([seg("2026-03-02", "08:00", "13:00", 0)], b)).toEqual(["2026-03-02 Pause verstoss"]); // 5 Std braucht 30 Min
    expect(rules([seg("2026-03-02", "08:00", "15:30", 30)], b)).toEqual(["2026-03-02 Pause verstoss"]); // 7 Std braucht 60 Min
    expect(rules([seg("2026-03-02", "05:00", "09:00")], b)).toEqual(["2026-03-02 Arbeitszeitfenster verstoss"]);
    expect(rules([seg("2026-03-02", "10:00", "18:00", 60), seg("2026-03-03", "05:30", "10:00")], b)).toContain("2026-03-03 Ruhezeit verstoss");
    const week = ["02", "03", "04", "05", "06"].map((d) => seg(`2026-03-${d}`, "08:00", "17:00", 60)); // 5 x 8 = 40, ok
    expect(rules(week, b)).toEqual([]);
    expect(rules([...week, seg("2026-03-07", "08:00", "10:00")], b)).toEqual(["2026-03-02 Wochenarbeitszeit verstoss", "2026-03-07 Fünf-Tage-Woche hinweis"].sort());
    // Woche über den Jahreswechsel zählt zusammen (28.12. bis 3.1.)
    const ny = ["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"].map((d) => seg(d, "08:00", "16:00", 60));
    expect(rules(ny, b)).toContain("2026-12-28 Wochenarbeitszeit verstoss");
    // Erwachsener: dieselbe Woche ohne Befund außer Samstag
    expect(rules([seg("2026-03-02", "08:00", "17:30", 60)], { birthday: "1990-01-01" })).toEqual(["2026-03-02 Tagesarbeitszeit hinweis"].sort());
  });
});

describe("Zuschläge", () => {
  it("Nacht 23–6 Uhr, Pausen anteilig", () => {
    expect(surchargeMinutes([seg("2026-03-03", "22:00", "06:00", 0, "2026-03-04")], none)).toEqual({ nightMin: 7 * 60, sundayMin: 0, holidayMin: 0, sundayHolidayMin: 0 });
    expect(surchargeMinutes([seg("2026-03-03", "22:00", "06:00", 60, "2026-03-04")], none).nightMin).toBe(Math.round(420 * (420 / 480)));
  });
  it("Sonntag und Feiertag, Mitternacht trennt", () => {
    const s = surchargeMinutes([seg("2026-03-07", "20:00", "02:00", 0, "2026-03-08")], none); // Sa → So
    expect(s.sundayMin).toBe(120);
    expect(s.nightMin).toBe(180); // 23–24 (60) und 0–2 (120)
    const h = new Map([["2026-04-03", "Karfreitag"]]);
    expect(surchargeMinutes([seg("2026-04-03", "08:00", "16:00")], h)).toEqual({ nightMin: 0, sundayMin: 0, holidayMin: 480, sundayHolidayMin: 0 });
  });
  it("Sommerzeit-Umstellung: Nacht mit 23 Stunden Länge", () => {
    // 28.3.2026 22:00 bis 29.3. 06:00 (Uhr springt 2→3): reale Dauer 7 Std
    const s = surchargeMinutes([seg("2026-03-28", "22:00", "06:00", 0, "2026-03-29")], none);
    expect(s.nightMin).toBe(6 * 60 + 0); // 23–06 real: 6 Std
    expect(s.sundayMin).toBe(5 * 60); // 0–6 Uhr, eine Stunde fällt aus
  });
});
