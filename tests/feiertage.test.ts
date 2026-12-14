import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { addMember, app, closeDb, makeCompany, resetDb, setupDb } from "./helpers";
import { asUser } from "../src/lib/db";
import { holidays } from "../src/lib/holidays";
import { addLocation, listHolidayOptions, listLocationInfos, setHolidayOptions, updateCompany, updateLocation } from "../src/lib/company";
import { freeDays, holidayBook, vacationBalance, createAbsence } from "../src/lib/absence";
import { getEmployment, saveEmployment, type EmploymentInput } from "../src/lib/employment";
import { AppError } from "../src/lib/service";

beforeAll(setupDb);
beforeEach(resetDb);
afterAll(closeDb);

const code = (p: Promise<unknown>) => p.then(() => "ok", (e) => (e instanceof AppError ? e.code : `ERR:${e.code ?? e.message}`));
const as = <T>(u: string, fn: Parameters<typeof asUser<T>>[2]) => asUser(app, u, fn);
const emp = (x: Partial<EmploymentInput> = {}): EmploymentInput => ({
  weeklyHours: 40, vacationDays: 30, carryover: 0, carryoverYear: 2027, balanceStartHours: 0, startDay: "2026-01-01", personnelNo: "", jobTitle: "",
  entryDate: "", qualification: "", springer: false, ...x,
});

describe("Zusatztage", () => {
  it("kommen nur dazu, wenn gewählt", () => {
    expect(holidays(2027, "BY").has("2027-08-15")).toBe(false);
    const x = new Set(["mariae_himmelfahrt", "friedensfest", "fronleichnam_regional", "heiligabend", "silvester"]);
    const h = holidays(2027, "SN", x);
    expect(h.get("2027-08-15")).toBe("Mariä Himmelfahrt");
    expect(h.get("2027-08-08")).toBe("Augsburger Friedensfest");
    expect(h.get("2027-05-27")).toBe("Fronleichnam");
    expect(h.get("2027-12-24")).toBe("Heiligabend");
    expect(h.get("2027-12-31")).toBe("Silvester");
  });
});

describe("Feiertage je Standort", () => {
  async function setup() {
    const o = await makeCompany("A");
    const e = await addMember(o.userId, o.companyId, "employee");
    await as(o.userId, async (c) => {
      await updateCompany(c, o.userId, o.companyId, { name: "A", street: "", zip: "", city: "", phone: "", state: "BE" });
      await addLocation(c, o.userId, o.companyId, { name: "München", address: "", state: "BY" });
    });
    const [loc] = await as(o.userId, (c) => listLocationInfos(c, o.companyId));
    return { o, e, loc };
  }

  it("Standort ohne Bundesland erbt das der Firma, Person mit Standort bekommt dessen Feiertage", async () => {
    const { o, e, loc } = await setup();
    expect(loc.state).toBe("BY");
    // 6.1. ist nur in Bayern frei, 8.3. nur in Berlin
    let fd = await as(e.userId, (c) => freeDays(c, o.companyId, e.userId, "2027-01-01", "2027-03-31"));
    expect(fd.get("2027-03-08")).toBe("Internationaler Frauentag");
    expect(fd.has("2027-01-06")).toBe(false);
    await as(o.userId, (c) => saveEmployment(c, o.userId, o.companyId, e.userId, emp({ locationId: loc.id })));
    fd = await as(e.userId, (c) => freeDays(c, o.companyId, e.userId, "2027-01-01", "2027-03-31"));
    expect(fd.get("2027-01-06")).toBe("Heilige Drei Könige");
    expect(fd.has("2027-03-08")).toBe(false);
    expect((await as(o.userId, (c) => getEmployment(c, o.companyId, e.userId, 2027)))?.locationId).toBe(loc.id);
    // Standort wieder auf „wie Firma“
    await as(o.userId, (c) => updateLocation(c, o.userId, o.companyId, loc.id, { name: "München", address: "", state: "" }));
    fd = await as(e.userId, (c) => freeDays(c, o.companyId, e.userId, "2027-01-01", "2027-03-31"));
    expect(fd.get("2027-03-08")).toBe("Internationaler Frauentag");
  });

  it("Urlaubstage zählen nach Standort und Zusatztagen", async () => {
    const { o, e, loc } = await setup();
    await as(o.userId, (c) => saveEmployment(c, o.userId, o.companyId, e.userId, emp({ locationId: loc.id })));
    await as(e.userId, (c) => createAbsence(c, e.userId, o.companyId, { type: "urlaub", from: "2027-01-04", to: "2027-01-08", note: "" }));
    // Mo–Fr mit 6.1. (Bayern) = 4 Tage
    expect((await as(e.userId, (c) => vacationBalance(c, o.companyId, e.userId, 2027))).planned).toBe(4);
    await as(o.userId, (c) => setHolidayOptions(c, o.userId, o.companyId, ["heiligabend"]));
    expect([...(await as(e.userId, (c) => listHolidayOptions(c, o.companyId)))]).toEqual(["heiligabend"]);
    const book = await as(e.userId, (c) => holidayBook(c, o.companyId));
    expect(book.of(e.userId).state).toBe("BY");
    expect(book.company.state).toBe("BE");
    expect(book.of(e.userId).extras.has("heiligabend")).toBe(true);
  });

  it("Rechte und Mandantentrennung", async () => {
    const { o, e, loc } = await setup();
    expect(await code(as(e.userId, (c) => setHolidayOptions(c, e.userId, o.companyId, ["silvester"])))).toBe("forbidden");
    expect(await code(as(o.userId, (c) => setHolidayOptions(c, o.userId, o.companyId, ["quatsch"])))).toBe("invalid");
    expect(await code(as(o.userId, (c) => addLocation(c, o.userId, o.companyId, { name: "X", address: "", state: "XX" })))).toBe("invalid");
    const b = await makeCompany("B");
    const bm = await addMember(b.userId, b.companyId, "employee");
    // Standort einer fremden Firma darf nicht zugewiesen werden
    expect(await code(as(b.userId, (c) => saveEmployment(c, b.userId, b.companyId, bm.userId, emp({ locationId: loc.id }))))).toBe("invalid");
    // fremde Firma sieht Optionen nicht
    await as(o.userId, (c) => setHolidayOptions(c, o.userId, o.companyId, ["silvester"]));
    expect((await as(b.userId, (c) => listHolidayOptions(c, o.companyId))).size).toBe(0);
    await as(b.userId, (c) => c.query("delete from holiday_options"));
    expect((await as(o.userId, (c) => listHolidayOptions(c, o.companyId))).size).toBe(1);
  });
});
