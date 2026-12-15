import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { addMember, admin, app, closeDb, makeCompany, resetDb, setupDb } from "./helpers";
import { asUser } from "../src/lib/db";
import { addBooking, getCarryoverExpiry, listBookings, saveCarryoverExpiry } from "../src/lib/balance";
import { createAbsence, decideAbsence, freeDays, setCarryover, vacationBalance } from "../src/lib/absence";
import { overview } from "../src/lib/calc";
import { AppError } from "../src/lib/service";
import { getSettings } from "../src/lib/worktime";

beforeAll(setupDb);
beforeEach(resetDb);
afterAll(closeDb);

const code = (p: Promise<unknown>) => p.then(() => "ok", (e) => (e instanceof AppError ? e.code : `ERR:${e.code ?? e.message}`));
const as = <T>(u: string, fn: Parameters<typeof asUser<T>>[2]) => asUser(app, u, fn);

describe("Konto-Buchungen", () => {
  it("Leitung bucht, Mitarbeiter sieht die eigenen, Fremde nichts", async () => {
    const o = await makeCompany("A");
    const e = await addMember(o.userId, o.companyId, "employee");
    const other = await makeCompany("B");
    await as(o.userId, (c) => addBooking(c, o.userId, o.companyId, e.userId, { day: "2027-01-31", hours: -10, kind: "auszahlung", note: "Januar" }));
    expect(await code(as(e.userId, (c) => addBooking(c, e.userId, o.companyId, e.userId, { day: "2027-01-31", hours: 5, kind: "korrektur", note: "ich" })))).toBe("forbidden");
    const mine = await as(e.userId, (c) => listBookings(c, o.companyId, e.userId));
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ minutes: -600, kind: "auszahlung", day: "2027-01-31", note: "Januar" });
    expect(await as(other.userId, (c) => listBookings(c, o.companyId, e.userId))).toHaveLength(0);
    expect(await code(as(other.userId, (c) => addBooking(c, other.userId, o.companyId, e.userId, { day: "2027-01-31", hours: -1, kind: "auszahlung", note: "" })))).toBe("forbidden");
  });

  it("Eingaben prüfen, nur anhängen", async () => {
    const o = await makeCompany("A");
    const b = (x: Partial<Parameters<typeof addBooking>[4]>) => as(o.userId, (c) => addBooking(c, o.userId, o.companyId, o.userId, { day: "2027-01-31", hours: -1, kind: "auszahlung", note: "", ...x }));
    expect(await code(b({ hours: 0 }))).toBe("invalid");
    expect(await code(b({ hours: 3 }))).toBe("invalid"); // Auszahlung zieht ab
    expect(await code(b({ kind: "korrektur", hours: 2, note: "" }))).toBe("invalid"); // Begründung fehlt
    expect(await code(b({ day: "nix" }))).toBe("invalid");
    expect(await code(b({ kind: "korrektur", hours: 2, note: "Fehler" }))).toBe("ok");
    // keine Änderung und kein Löschen durch die App
    await expect(as(o.userId, (c) => c.query("update balance_bookings set minutes = 1"))).rejects.toThrow();
    await expect(as(o.userId, (c) => c.query("delete from balance_bookings"))).rejects.toThrow();
    expect(await as(o.userId, (c) => listBookings(c, o.companyId, o.userId))).toHaveLength(1);
  });

  it("Buchungen verändern das Konto", async () => {
    const o = await makeCompany("A");
    await as(o.userId, (c) => addBooking(c, o.userId, o.companyId, o.userId, { day: "2027-02-10", hours: -8, kind: "auszahlung", note: "" }));
    await as(o.userId, (c) => addBooking(c, o.userId, o.companyId, o.userId, { day: "2027-03-20", hours: 2, kind: "korrektur", note: "Nachtrag" }));
    const s = (await as(o.userId, (c) => getSettings(c, o.companyId, o.userId)))!;
    expect(s.adjustments).toHaveLength(2);
    const month = { first: "2027-02-01", last: "2027-02-28" };
    const base = { weeklyMinutes: 0, balanceStartMinutes: 0, startDay: "2027-01-01" };
    const now = new Date("2027-04-01T10:00:00Z");
    const o1 = overview({ month, entries: [], settings: { ...base, adjustments: s.adjustments }, now });
    expect(o1.balanceMin).toBe(-480); // Februar: nur die Auszahlung
    const o2 = overview({ month: { first: "2027-03-01", last: "2027-03-31" }, entries: [], settings: { ...base, adjustments: s.adjustments }, now });
    expect(o2.balanceMin).toBe(-480 + 120);
  });
});

describe("Freizeitausgleich", () => {
  it("nimmt das Soll nicht weg und zählt nicht als Urlaub", async () => {
    const o = await makeCompany("A");
    const e = await addMember(o.userId, o.companyId, "employee");
    const id = await as(e.userId, (c) => createAbsence(c, e.userId, o.companyId, { type: "ausgleich", from: "2027-02-01", to: "2027-02-02", note: "" }));
    await as(o.userId, (c) => decideAbsence(c, o.userId, o.companyId, id, true, ""));
    expect((await as(e.userId, (c) => freeDays(c, o.companyId, e.userId, "2027-02-01", "2027-02-05"))).size).toBe(0);
    const b = await as(e.userId, (c) => vacationBalance(c, o.companyId, e.userId, 2027));
    expect(b.taken).toBe(0);
    expect(b.remaining).toBe(30);
    // Urlaub dagegen nimmt das Soll weg
    const u = await as(e.userId, (c) => createAbsence(c, e.userId, o.companyId, { type: "urlaub", from: "2027-02-03", to: "2027-02-03", note: "" }));
    await as(o.userId, (c) => decideAbsence(c, o.userId, o.companyId, u, true, ""));
    expect((await as(e.userId, (c) => freeDays(c, o.companyId, e.userId, "2027-02-01", "2027-02-05"))).has("2027-02-03")).toBe(true);
  });
});

describe("Resturlaub-Verfall", () => {
  const setup = async () => {
    const o = await makeCompany("A");
    await as(o.userId, (c) => setCarryover(c, o.userId, o.companyId, o.userId, 2027, 5));
    await admin.query("update member_settings set vacation_days = 30 where user_id = $1", [o.userId]).catch(() => {});
    return o;
  };

  it("bis zum Stichtag nichts verfallen, danach der ungenommene Rest", async () => {
    const o = await setup();
    // zwei Urlaubstage im Januar (Mo, Di)
    await as(o.userId, (c) => createAbsence(c, o.userId, o.companyId, { type: "urlaub", from: "2027-01-04", to: "2027-01-05", note: "", userId: o.userId }));
    const before = await as(o.userId, (c) => vacationBalance(c, o.companyId, o.userId, 2027, new Date("2027-03-15T10:00:00Z")));
    expect(before.forfeited).toBe(0);
    const after = await as(o.userId, (c) => vacationBalance(c, o.companyId, o.userId, 2027, new Date("2027-04-02T10:00:00Z")));
    expect(after.expiry).toBe("2027-03-31");
    expect(after.forfeited).toBe(3); // 5 Übertrag, 2 davon bis 31.3. genommen
    expect(after.remaining).toBe(after.entitlement + 5 - 3 - 2);
  });

  it("Stichtag einstellbar, leer = verfällt nie, nur Leitung", async () => {
    const o = await setup();
    const e = await addMember(o.userId, o.companyId, "employee");
    expect(await as(o.userId, (c) => getCarryoverExpiry(c, o.companyId))).toBe("03-31");
    expect(await code(as(e.userId, (c) => saveCarryoverExpiry(c, e.userId, o.companyId, "")))).toBe("forbidden");
    expect(await code(as(o.userId, (c) => saveCarryoverExpiry(c, o.userId, o.companyId, "13-40")))).toBe("invalid");
    await as(o.userId, (c) => saveCarryoverExpiry(c, o.userId, o.companyId, ""));
    const b = await as(o.userId, (c) => vacationBalance(c, o.companyId, o.userId, 2027, new Date("2027-09-01T10:00:00Z")));
    expect(b).toMatchObject({ forfeited: 0, expiry: null });
    await as(o.userId, (c) => saveCarryoverExpiry(c, o.userId, o.companyId, "06-30"));
    const b2 = await as(o.userId, (c) => vacationBalance(c, o.companyId, o.userId, 2027, new Date("2027-07-01T10:00:00Z")));
    expect(b2.forfeited).toBe(5);
  });
});
