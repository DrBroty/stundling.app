import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { admin, addMember, app, closeDb, makeCompany, resetDb, setupDb, PW } from "./helpers";
import { asUser } from "../src/lib/db";
import { deleteAccount, exportOwnData, getProfile, updateProfile, type Profile } from "../src/lib/account";
import { getEmployment, saveEmployment, type EmploymentInput } from "../src/lib/employment";
import { vacationBalance } from "../src/lib/absence";
import { AppError } from "../src/lib/service";

beforeAll(setupDb);
beforeEach(resetDb);
afterAll(closeDb);

const code = (p: Promise<unknown>) => p.then(() => "ok", (e) => (e instanceof AppError ? e.code : `ERR:${e.code ?? e.message}`));
const prof = (x: Partial<Profile> = {}): Profile => ({ name: "Mia M", street: "Weg 1", zip: "10115", city: "Berlin", phone: "0170 123", birthday: "1990-05-17", ...x });
const emp = (x: Partial<EmploymentInput> = {}): EmploymentInput => ({
  weeklyHours: 32, vacationDays: 28, carryover: 4, carryoverYear: 2027, balanceStartHours: 0, startDay: "2026-01-01", personnelNo: "P-7", jobTitle: "Erzieherin", entryDate: "2025-08-01", qualification: "fachkraft", springer: true, ...x,
});
const setup = async () => {
  const o = await makeCompany("A");
  const m = await addMember(o.userId, o.companyId, "manager");
  const e = await addMember(o.userId, o.companyId, "employee");
  const f = await addMember(o.userId, o.companyId, "employee");
  return { o, m, e, f, cid: o.companyId };
};
const as = <T>(u: string, fn: Parameters<typeof asUser<T>>[2]) => asUser(app, u, fn);

describe("Persönliche Daten", () => {
  it("speichern, lesen, ungültiges Geburtsdatum abgelehnt", async () => {
    const { e } = await setup();
    await as(e.userId, (c) => updateProfile(c, e.userId, prof()));
    expect(await as(e.userId, (c) => getProfile(c, e.userId))).toEqual(prof());
    for (const bad of [{ birthday: "2999-01-01" }, { birthday: "gestern" }, { name: " " }, { zip: "12345678901" }])
      expect(await code(as(e.userId, (c) => updateProfile(c, e.userId, prof(bad))))).toBe("invalid");
    await as(e.userId, (c) => updateProfile(c, e.userId, prof({ birthday: "" })));
    expect((await as(e.userId, (c) => getProfile(c, e.userId))).birthday).toBe("");
  });

  it("Leitung sieht die Daten der Mitarbeiter, Kollegen und Fremde nicht, nur die eigene Person ändert", async () => {
    const { m, e, f, cid } = await setup();
    await as(e.userId, (c) => updateProfile(c, e.userId, prof()));
    expect(await as(m.userId, (c) => getEmployment(c, cid, e.userId, 2027))).toMatchObject({ street: "Weg 1", phone: "0170 123", birthday: "1990-05-17" });
    expect(await as(f.userId, (c) => getEmployment(c, cid, e.userId, 2027))).toBeNull(); // Kollege sieht die Person nicht
    const other = await makeCompany("B");
    expect(await as(other.userId, (c) => getEmployment(c, cid, e.userId, 2027))).toBeNull();
    // Fremde Änderung: RLS lässt 0 Zeilen zu, die Daten bleiben
    const before = (await admin.query("select pii_enc from users where id=$1", [e.userId])).rows[0].pii_enc;
    await as(m.userId, (c) => c.query("update users set pii_enc='Hack' where id=$1", [e.userId]));
    await as(other.userId, (c) => c.query("update users set pii_enc='Hack' where id=$1", [e.userId]));
    expect((await admin.query("select pii_enc from users where id=$1", [e.userId])).rows[0].pii_enc).toBe(before);
    expect(await as(e.userId, (c) => getProfile(c, e.userId))).toMatchObject({ street: "Weg 1" });
  });

  it("Konto löschen entfernt auch Anschrift, Telefon, Geburtstag; Export enthält sie vorher", async () => {
    const { e } = await setup();
    await as(e.userId, (c) => updateProfile(c, e.userId, prof()));
    const d = await as(e.userId, (c) => exportOwnData(c, e.userId));
    expect(d.konto).toMatchObject({ street: "Weg 1", phone: "0170 123" });
    await as(e.userId, (c) => deleteAccount(c, e.userId, PW));
    expect((await admin.query("select street, zip, city, phone, birthday from users where id=$1", [e.userId])).rows[0]).toEqual({ street: "", zip: "", city: "", phone: "", birthday: null });
  });
});

describe("Vertragsdaten", () => {
  it("Leitung speichert Wochenstunden, Urlaub, Übertrag, Eintritt; wirkt auf den Resturlaub", async () => {
    const { m, e, cid } = await setup();
    await as(m.userId, (c) => saveEmployment(c, m.userId, cid, e.userId, emp()));
    const x = await as(m.userId, (c) => getEmployment(c, cid, e.userId, 2027));
    expect(x).toMatchObject({ weeklyMinutes: 1920, vacationDays: 28, carryover: 4, personnelNo: "P-7", jobTitle: "Erzieherin", entryDate: "2025-08-01", startDay: "2026-01-01" });
    expect((await as(e.userId, (c) => vacationBalance(c, cid, e.userId, 2027))).remaining).toBe(32);
    // Mitarbeiter sieht seine eigenen Vertragsdaten, ändert sie nicht
    expect(await as(e.userId, (c) => getEmployment(c, cid, e.userId, 2027))).toMatchObject({ weeklyMinutes: 1920 });
    expect(await code(as(e.userId, (c) => saveEmployment(c, e.userId, cid, e.userId, emp({ weeklyHours: 60 }))))).toBe("forbidden");
    expect((await admin.query("select weekly_minutes from member_settings where user_id=$1", [e.userId])).rows[0].weekly_minutes).toBe(1920);
  });

  it("Eingaben werden geprüft, fremde Personen und Firmen abgelehnt", async () => {
    const { m, e, cid } = await setup();
    const t = (x: Partial<EmploymentInput>) => code(as(m.userId, (c) => saveEmployment(c, m.userId, cid, e.userId, emp(x))));
    expect(await t({ weeklyHours: 80 })).toBe("invalid");
    expect(await t({ vacationDays: 400 })).toBe("invalid");
    expect(await t({ startDay: "kaputt" })).toBe("invalid");
    expect(await t({ entryDate: "kaputt" })).toBe("invalid");
    expect(await t({ jobTitle: "x".repeat(81) })).toBe("invalid");
    expect(await t({ qualification: "chef" })).toBe("invalid");
    const other = await makeCompany("B");
    expect(await code(as(m.userId, (c) => saveEmployment(c, m.userId, cid, other.userId, emp())))).toBe("not_found");
    expect(await code(as(other.userId, (c) => saveEmployment(c, other.userId, cid, e.userId, emp())))).toBe("forbidden");
  });
});
