import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { addMember, app, admin, closeDb, makeCompany, PW, resetDb, setupDb } from "./helpers";
import { asUser } from "../src/lib/db";
import {
  AppError, acceptInvitationAsUser, acceptInvitationNewUser, changeRole, createInvitation, createSession,
  getInvitation, getMemberships, getSessionUser, listMembers, loginWithPassword, registerOwner, removeMember,
  deleteSession,
} from "../src/lib/service";

beforeAll(setupDb);
beforeEach(resetDb);
afterAll(closeDb);

const code = (p: Promise<unknown>) => p.then(() => "ok", (e) => (e instanceof AppError ? e.code : `ERR:${e.message}`));

describe("Registrierung und Login", () => {
  it("legt Benutzer, Firma und Inhaber an", async () => {
    const r = await makeCompany("Acme", "Chef@Acme.test");
    const ms = await asUser(app, r.userId, (c) => getMemberships(c, r.userId));
    expect(ms).toEqual([{ companyId: r.companyId, companyName: "Acme", role: "owner" }]);
    const u = await admin.query("select email, password_hash from users");
    expect(u.rows[0].email).toBe("chef@acme.test");
    expect(u.rows[0].password_hash).not.toContain(PW);
  });
  it("lehnt doppelte E-Mail ab (auch mit Großschreibung)", async () => {
    await makeCompany("A", "x@a.test");
    expect(await code(registerOwner(app, { email: "X@A.test", name: "n", password: PW, companyName: "B" }))).toBe("email_taken");
  });
  it("validiert Eingaben", async () => {
    expect(await code(registerOwner(app, { email: "kaputt", name: "n", password: PW, companyName: "B" }))).toBe("invalid");
    expect(await code(registerOwner(app, { email: "a@b.test", name: "n", password: "kurz", companyName: "B" }))).toBe("invalid");
    expect(await code(registerOwner(app, { email: "a@b.test", name: "n", password: PW, companyName: " " }))).toBe("invalid");
  });
  it("Login: richtig, falsch, unbekannt", async () => {
    const r = await makeCompany("A", "a@a.test");
    expect(await loginWithPassword(app, "A@a.test", PW)).toBe(r.userId);
    expect(await code(loginWithPassword(app, "a@a.test", `${PW}x`))).toBe("bad_login");
    expect(await code(loginWithPassword(app, "nobody@a.test", PW))).toBe("bad_login");
  });
  it("Sitzung: gültig, abgelaufen, gelöscht", async () => {
    const r = await makeCompany("A");
    const s = await createSession(app, r.userId);
    expect((await getSessionUser(app, s.token))?.id).toBe(r.userId);
    expect(await admin.query("select 1 from sessions where token_hash=$1", [s.token])).toHaveProperty("rowCount", 0); // nur Hash gespeichert
    await admin.query("update sessions set expires_at = now() - interval '1 minute'");
    expect(await getSessionUser(app, s.token)).toBeNull();
    const s2 = await createSession(app, r.userId);
    await deleteSession(app, s2.token);
    expect(await getSessionUser(app, s2.token)).toBeNull();
  });
});

describe("Einladungen", () => {
  it("Inhaber lädt Mitarbeiter ein, neue Person tritt bei", async () => {
    const o = await makeCompany("A");
    const m = await addMember(o.userId, o.companyId, "employee", "ma@a.test");
    const ms = await asUser(app, m.userId, (c) => getMemberships(c, m.userId));
    expect(ms[0]).toMatchObject({ companyId: o.companyId, role: "employee" });
  });
  it("Link ist nur einmal nutzbar und läuft ab", async () => {
    const o = await makeCompany("A");
    const { token } = await asUser(app, o.userId, (c) => createInvitation(c, o.userId, o.companyId, { email: "x@a.test", role: "employee" }));
    await acceptInvitationNewUser(app, token, { name: "X", password: PW });
    expect(await getInvitation(app, token)).toBeNull();
    expect(await code(acceptInvitationNewUser(app, token, { name: "Y", password: PW }))).toBe("invite_invalid");
    const t2 = await asUser(app, o.userId, (c) => createInvitation(c, o.userId, o.companyId, { email: "z@a.test", role: "employee" }));
    await admin.query("update invitations set expires_at = now() - interval '1 second' where email='z@a.test'");
    expect(await getInvitation(app, t2.token)).toBeNull();
  });
  it("Bestehende Person nimmt an; falsche Person nicht", async () => {
    const a = await makeCompany("A");
    const b = await makeCompany("B", "b@b.test");
    const other = await makeCompany("C", "c@c.test");
    const { token } = await asUser(app, a.userId, (c) => createInvitation(c, a.userId, a.companyId, { email: "b@b.test", role: "manager" }));
    expect(await code(asUser(app, other.userId, (c) => acceptInvitationAsUser(c, token, other.userId)))).toBe("wrong_user");
    expect(await code(acceptInvitationNewUser(app, token, { name: "B", password: PW }))).toBe("user_exists");
    await asUser(app, b.userId, (c) => acceptInvitationAsUser(c, token, b.userId));
    const ms = await asUser(app, b.userId, (c) => getMemberships(c, b.userId));
    expect(ms.map((m) => `${m.companyName}:${m.role}`).sort()).toEqual(["A:manager", "B:owner"]);
  });
  it("Rechte: Leitung lädt nur Mitarbeiter ein, Mitarbeiter niemanden", async () => {
    const o = await makeCompany("A");
    const mgr = await addMember(o.userId, o.companyId, "manager");
    const emp = await addMember(o.userId, o.companyId, "employee");
    const inv = (uid: string, role: "manager" | "employee") =>
      code(asUser(app, uid, (c) => createInvitation(c, uid, o.companyId, { email: `n${Math.random()}@x.test`, role })));
    expect(await inv(mgr.userId, "employee")).toBe("ok");
    expect(await inv(mgr.userId, "manager")).toBe("forbidden");
    expect(await inv(emp.userId, "employee")).toBe("forbidden");
  });
  it("Schon Mitglied: keine zweite Einladung", async () => {
    const o = await makeCompany("A");
    await addMember(o.userId, o.companyId, "employee", "dup@a.test");
    expect(await code(asUser(app, o.userId, (c) => createInvitation(c, o.userId, o.companyId, { email: "dup@a.test", role: "employee" })))).toBe("already_member");
  });
});

describe("Mitglieder verwalten", () => {
  it("Rollen ändern nur durch Inhaber; letzter Inhaber bleibt", async () => {
    const o = await makeCompany("A");
    const mgr = await addMember(o.userId, o.companyId, "manager");
    const emp = await addMember(o.userId, o.companyId, "employee");
    expect(await code(asUser(app, mgr.userId, (c) => changeRole(c, mgr.userId, o.companyId, emp.userId, "manager")))).toBe("forbidden");
    expect(await code(asUser(app, o.userId, (c) => changeRole(c, o.userId, o.companyId, emp.userId, "manager")))).toBe("ok");
    expect(await code(asUser(app, o.userId, (c) => changeRole(c, o.userId, o.companyId, o.userId, "employee")))).toBe("last_owner");
    expect(await code(asUser(app, o.userId, (c) => removeMember(c, o.userId, o.companyId, o.userId)))).toBe("last_owner");
  });
  it("Entfernen: Leitung nur Mitarbeiter, Mitarbeiter darf selbst gehen", async () => {
    const o = await makeCompany("A");
    const mgr = await addMember(o.userId, o.companyId, "manager");
    const mgr2 = await addMember(o.userId, o.companyId, "manager");
    const emp = await addMember(o.userId, o.companyId, "employee");
    expect(await code(asUser(app, mgr.userId, (c) => removeMember(c, mgr.userId, o.companyId, mgr2.userId)))).toBe("forbidden");
    expect(await code(asUser(app, mgr.userId, (c) => removeMember(c, mgr.userId, o.companyId, o.userId)))).toBe("forbidden");
    expect(await code(asUser(app, emp.userId, (c) => removeMember(c, emp.userId, o.companyId, emp.userId)))).toBe("ok");
    const members = await asUser(app, o.userId, (c) => listMembers(c, o.companyId));
    expect(members.map((m) => m.role)).toEqual(["owner", "manager", "manager"]);
  });
});
