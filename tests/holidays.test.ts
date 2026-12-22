import { describe, expect, it } from "bun:test";
import { easter, holidays, workdays } from "../src/lib/holidays";

describe("Feiertage", () => {
  it("Ostern stimmt", () => {
    expect(easter(2024)).toBe("2024-03-31");
    expect(easter(2025)).toBe("2025-04-20");
    expect(easter(2026)).toBe("2026-04-05");
    expect(easter(2027)).toBe("2027-03-28");
  });
  it("bundesweite Feiertage 2026", () => {
    const h = holidays(2026, "");
    expect(h.get("2026-04-03")).toBe("Karfreitag");
    expect(h.get("2026-04-06")).toBe("Ostermontag");
    expect(h.get("2026-05-14")).toBe("Christi Himmelfahrt");
    expect(h.get("2026-05-25")).toBe("Pfingstmontag");
    expect(h.size).toBe(9);
  });
  it("Länder-Feiertage", () => {
    expect(holidays(2026, "BE").get("2026-03-08")).toBe("Internationaler Frauentag");
    expect(holidays(2026, "BY").get("2026-06-04")).toBe("Fronleichnam");
    expect(holidays(2026, "BY").get("2026-01-06")).toBe("Heilige Drei Könige");
    expect(holidays(2026, "SN").get("2026-11-18")).toBe("Buß- und Bettag");
    expect(holidays(2026, "SN").get("2026-10-31")).toBe("Reformationstag");
    expect(holidays(2026, "NW").get("2026-11-01")).toBe("Allerheiligen");
    expect(holidays(2026, "BB").get("2026-04-05")).toBe("Ostersonntag"); // nur Brandenburg
    expect(holidays(2026, "BB").get("2026-05-24")).toBe("Pfingstsonntag");
    expect(holidays(2026, "BE").has("2026-04-05")).toBe(false);
    expect(holidays(2026, "TH").get("2026-09-20")).toBe("Weltkindertag");
    expect(holidays(2026, "HH").get("2026-10-31")).toBe("Reformationstag");
    expect(holidays(2026, "BE").has("2026-06-04")).toBe(false);
    expect(holidays(2022, "MV").has("2022-03-08")).toBe(false);
    expect(holidays(2023, "MV").has("2023-03-08")).toBe(true);
    expect(holidays(2026, "SL").size).toBe(9 + 3 /* Fronleichnam, Mariä Himmelfahrt, Allerheiligen */);
  });
  it("Arbeitstage ohne Wochenende und Feiertage", () => {
    expect(workdays("2026-12-21", "2026-12-31", "")).toBe(8); // 21.–24. (4) + 28.–31. (4), der 25. ist Feiertag
    expect(workdays("2026-04-01", "2026-04-07", "")).toBe(3); // Mi, Do, Di (Fr Karfreitag, Mo Ostermontag)
    expect(workdays("2026-12-26", "2026-12-27", "")).toBe(0);
  });
});
