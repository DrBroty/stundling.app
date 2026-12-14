import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { admin, addMember, app, closeDb, makeCompany, PW, resetDb, setupDb } from "./helpers";
import { asUser } from "../src/lib/db";
import {
  addLocation, createCompany, deleteCompany, getCompany, listLocationInfos, transferOwnership, updateCompany, updateLocation,
} from "../src/lib/company";
import { AppError, getMemberships, removeMember } from "../src/lib/service";

beforeAll(setupDb);
beforeEach(resetDb);
afterAll(closeDb);

const code = (p: Promise<unknown>) => p.then(() => "ok", (e) => (e instanceof AppError ? e.code : `ERR:${e.code ?? e.message}`));
const data = { name: "Kita Sonne", street: "Weg 1", zip: "10115", city: "Berlin", phone: "030 1234", state: "BE" };

describe("Firmenkonto", () => {
  it("Inhaber ändert Firmendaten, Leitung und Mitarbeiter nicht", async () => {
    const o = await makeCompany("A");
    const m = await addMember(o.userId, o.companyId, "manager");
    const e = await addMember(o.userId, o.companyId, "employee");
    await asUser(app, o.userId, (c) => updateCompany(c, o.userId, o.companyId, data));
    expect(await asUser(app, e.userId, (c) => getCompany(c, o.companyId))).toMatchObject({ name: "Kita Sonne", state: "BE", zip: "10115" });
    for (const u of [m.userId, e.userId])
      expect(await code(asUser(app, u, (c) => updateCompany(c, u, o.companyId, { ...data, name: "Gekapert" })))).toBe("forbidden");
    expect((await admin.query("select name from companies where id=$1", [o.companyId])).rows[0].name).toBe("Kita Sonne");
  });

  it("Eingaben werden geprüft", async () => {
    const o = await makeCompany("A");
    const bad = (x: Partial<typeof data>) => code(asUser(app, o.userId, (c) => updateCompany(c, o.userId, o.companyId, { ...data, ...x })));
    expect(await bad({ name: " " })).toBe("invalid");
    expect(await bad({ state: "XX" })).toBe("invalid");
    expect(await bad({ zip: "123456789012" })).toBe("invalid");
  });

  it("Fremde Person sieht und ändert fremde Firma nicht", async () => {
    const a = await makeCompany("A");
    const b = await makeCompany("B");
    expect(await asUser(app, b.userId, (c) => getCompany(c, a.companyId))).toBeNull();
    expect(await code(asUser(app, b.userId, (c) => updateCompany(c, b.userId, a.companyId, data)))).toBe("forbidden");
  });

  it("Weitere Firma anlegen: Person wird Inhaber", async () => {
    const o = await makeCompany("A");
    const id = await asUser(app, o.userId, (c) => createCompany(c, o.userId, "Zweite GmbH"));
    const ms = await asUser(app, o.userId, (c) => getMemberships(c, o.userId));
    expect(ms.map((m) => `${m.companyName}:${m.role}`).sort()).toEqual(["A:owner", "Zweite GmbH:owner"]);
    expect(id).toBeTruthy();
    expect(await code(asUser(app, o.userId, (c) => createCompany(c, o.userId, " ")))).toBe("invalid");
  });

  it("Standorte mit Adresse: Leitung darf, Mitarbeiter nicht, Doppelte werden abgelehnt", async () => {
    const o = await makeCompany("A");
    const m = await addMember(o.userId, o.companyId, "manager");
    const e = await addMember(o.userId, o.companyId, "employee");
    await asUser(app, m.userId, (c) => addLocation(c, m.userId, o.companyId, { name: "Haus Nord", address: "Weg 2, Berlin" }));
    expect(await code(asUser(app, m.userId, (c) => addLocation(c, m.userId, o.companyId, { name: "haus nord", address: "" })))).toBe("invalid");
    expect(await code(asUser(app, e.userId, (c) => addLocation(c, e.userId, o.companyId, { name: "X", address: "" })))).toBe("forbidden");
    const [loc] = await asUser(app, e.userId, (c) => listLocationInfos(c, o.companyId));
    expect(loc).toMatchObject({ name: "Haus Nord", address: "Weg 2, Berlin" });
    await asUser(app, m.userId, (c) => updateLocation(c, m.userId, o.companyId, loc.id, { name: "Haus Süd", address: "" }));
    expect((await admin.query("select name,address from locations")).rows[0]).toEqual({ name: "Haus Süd", address: "" });
    expect(await code(asUser(app, e.userId, (c) => updateLocation(c, e.userId, o.companyId, loc.id, { name: "Hack", address: "" })))).toBe("forbidden");
    const b = await makeCompany("B");
    expect(await code(asUser(app, b.userId, (c) => updateLocation(c, b.userId, o.companyId, loc.id, { name: "Hack", address: "" })))).toBe("forbidden");
  });

  it("Inhaberschaft übergeben: Ziel wird Inhaber, bisheriger Inhaber Leitung", async () => {
    const o = await makeCompany("A");
    const m = await addMember(o.userId, o.companyId, "manager");
    const e = await addMember(o.userId, o.companyId, "employee");
    expect(await code(asUser(app, m.userId, (c) => transferOwnership(c, m.userId, o.companyId, m.userId)))).toBe("forbidden");
    expect(await code(asUser(app, o.userId, (c) => transferOwnership(c, o.userId, o.companyId, o.userId)))).toBe("invalid");
    await asUser(app, o.userId, (c) => transferOwnership(c, o.userId, o.companyId, m.userId));
    const roles = Object.fromEntries((await admin.query("select user_id, role from memberships where company_id=$1", [o.companyId])).rows.map((r) => [r.user_id, r.role]));
    expect(roles[m.userId]).toBe("owner");
    expect(roles[o.userId]).toBe("manager");
    expect(roles[e.userId]).toBe("employee");
    // fremde Person ist kein Mitglied
    const b = await makeCompany("B");
    expect(await code(asUser(app, m.userId, (c) => transferOwnership(c, m.userId, o.companyId, b.userId)))).toBe("not_found");
  });

  it("Firma verlassen: Mitarbeiter ja, letzter Inhaber nein", async () => {
    const o = await makeCompany("A");
    const e = await addMember(o.userId, o.companyId, "employee");
    await asUser(app, e.userId, (c) => removeMember(c, e.userId, o.companyId, e.userId));
    expect((await admin.query("select 1 from memberships where user_id=$1", [e.userId])).rowCount).toBe(0);
    expect(await code(asUser(app, o.userId, (c) => removeMember(c, o.userId, o.companyId, o.userId)))).toBe("last_owner");
  });

  it("Firma löschen: nur Inhaber, Name und Passwort nötig, alle Daten weg, andere Firma bleibt", async () => {
    const o = await makeCompany("A");
    const m = await addMember(o.userId, o.companyId, "manager");
    const b = await makeCompany("B");
    await admin.query(
      "insert into work_entries(id,company_id,user_id,started_at,ended_at,source) values (gen_random_uuid(),$1,$2,'2026-01-05 07:00+00','2026-01-05 15:00+00','manual')",
      [o.companyId, m.userId],
    );
    await asUser(app, o.userId, (c) => addLocation(c, o.userId, o.companyId, { name: "X", address: "" }));
    expect(await code(asUser(app, m.userId, (c) => deleteCompany(c, m.userId, o.companyId, PW, "A")))).toBe("forbidden");
    expect(await code(asUser(app, o.userId, (c) => deleteCompany(c, o.userId, o.companyId, PW, "falsch")))).toBe("name_mismatch");
    expect(await code(asUser(app, o.userId, (c) => deleteCompany(c, o.userId, o.companyId, "falsch", "a")))).toBe("bad_password");
    expect(await code(asUser(app, b.userId, (c) => deleteCompany(c, b.userId, o.companyId, PW, "A")))).toBe("forbidden");
    await asUser(app, o.userId, (c) => deleteCompany(c, o.userId, o.companyId, PW, " a "));
    for (const t of ["companies", "memberships", "work_entries", "locations"])
      expect((await admin.query(`select 1 from ${t} where ${t === "companies" ? "id" : "company_id"}=$1`, [o.companyId])).rowCount).toBe(0);
    expect((await admin.query("select 1 from companies where id=$1", [b.companyId])).rowCount).toBe(1);
    expect((await admin.query("select 1 from users where id=$1", [m.userId])).rowCount).toBe(1);
  });
});
