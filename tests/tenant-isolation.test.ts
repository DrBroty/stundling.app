import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { addMember, app, admin, closeDb, makeCompany, PW, resetDb, setupDb } from "./helpers";
import { asUser } from "../src/lib/db";
import { AppError, createInvitation, listInvitations, listMembers, removeMember, changeRole, revokeInvitation } from "../src/lib/service";

/**
 * Mandantentrennung: Zwei Firmen, jeweils Inhaber, Leitung, Mitarbeiter.
 * Alle Prüfungen laufen mit der App-Rolle (RLS aktiv), also so wie in Produktion.
 * Es werden bewusst Abfragen OHNE Firmenfilter benutzt: Postgres selbst muss trennen.
 */
type Co = Awaited<ReturnType<typeof setup>>;
async function setup(name: string) {
  const o = await makeCompany(name);
  const mgr = await addMember(o.userId, o.companyId, "manager");
  const emp = await addMember(o.userId, o.companyId, "employee");
  await asUser(app, o.userId, (c) => createInvitation(c, o.userId, o.companyId, { email: `offen@${name}.test`, role: "employee" }));
  await admin.query("insert into passkeys(id,user_id,public_key,label) values ($1,$2,'\\x00','pk')", [`pk-${name}`, o.userId]);
  return { name, o, mgr, emp };
}

let A: Co, B: Co;
beforeAll(setupDb);
afterAll(closeDb);
beforeEach(async () => {
  await resetDb();
  A = await setup("alpha");
  B = await setup("beta");
});

const count = (uid: string, sql: string, params: unknown[] = []) =>
  asUser(app, uid, async (c) => (await c.query(sql, params)).rowCount);
const rows = (uid: string, sql: string, params: unknown[] = []) =>
  asUser(app, uid, async (c) => (await c.query(sql, params)).rows);

describe("Lesen ohne Firmenfilter", () => {
  for (const role of ["o", "mgr", "emp"] as const) {
    it(`${role} von Firma A sieht nichts von Firma B`, async () => {
      const uid = A[role].userId;
      const cos = await rows(uid, "select id from companies");
      expect(cos.map((r) => r.id)).toEqual([A.o.companyId]);
      expect(await count(uid, "select 1 from memberships where company_id=$1", [B.o.companyId])).toBe(0);
      expect(await count(uid, "select 1 from invitations where company_id=$1", [B.o.companyId])).toBe(0);
      expect(await count(uid, "select 1 from users where id = any($1)", [[B.o.userId, B.mgr.userId, B.emp.userId]])).toBe(0);
      expect(await count(uid, "select 1 from passkeys where user_id=$1", [B.o.userId])).toBe(0);
      const mem = await rows(uid, "select company_id from memberships");
      expect(mem.every((r) => r.company_id === A.o.companyId)).toBe(true);
    });
  }
  it("Inhaber A sieht alle 3 Mitglieder und die 3 Einladungen (2 angenommen, 1 offen) der eigenen Firma, nicht mehr", async () => {
    expect(await count(A.o.userId, "select 1 from memberships")).toBe(3);
    expect(await count(A.o.userId, "select 1 from users")).toBe(3);
    expect(await count(A.o.userId, "select 1 from invitations")).toBe(3);
  });
  it("Mitarbeiter sieht nur sich selbst und die eigene Einladung (keine Kollegen, keine fremden Einladungen)", async () => {
    expect(await count(A.emp.userId, "select 1 from memberships")).toBe(1);
    expect(await count(A.emp.userId, "select 1 from users")).toBe(1);
    expect(await rows(A.emp.userId, "select email from invitations")).toEqual([{ email: A.emp.email }]);
  });
  it("Ohne Benutzerkontext ist alles leer", async () => {
    for (const t of ["users", "companies", "memberships", "invitations", "passkeys"]) {
      const r = await app.query(`select 1 from ${t}`);
      expect(r.rowCount, t).toBe(0);
    }
  });
  it("Kontext leckt nicht über die Verbindung (Pool)", async () => {
    for (let i = 0; i < 20; i++) await asUser(app, A.o.userId, (c) => c.query("select 1"));
    expect((await app.query("select 1 from companies")).rowCount).toBe(0);
  });
  it("Service-Funktionen liefern nur eigene Daten, auch mit fremder Firmen-ID", async () => {
    expect(await asUser(app, A.o.userId, (c) => listMembers(c, B.o.companyId))).toEqual([]);
    expect(await asUser(app, A.o.userId, (c) => listInvitations(c, B.o.companyId))).toEqual([]);
  });
});

describe("Schreiben in fremde Firma", () => {
  const denied = async (p: Promise<unknown>) => {
    const r = await p.then(() => "ok", (e) => (e instanceof AppError ? `app:${e.code}` : `db:${e.code ?? e.message}`));
    return r;
  };
  it("Einladung in fremde Firma: abgelehnt", async () => {
    const r = await denied(asUser(app, A.o.userId, (c) => createInvitation(c, A.o.userId, B.o.companyId, { email: "evil@x.test", role: "employee" })));
    expect(r).toBe("app:forbidden");
    // auch direkt per SQL, an der App-Logik vorbei:
    const r2 = await denied(asUser(app, A.o.userId, (c) =>
      c.query("insert into invitations(company_id,email,role,token_hash,expires_at) values ($1,'e@x.test','employee','h1', now()+interval '1 day')", [B.o.companyId])));
    expect(r2).toBe("db:42501");
  });
  it("Sich selbst in fremde Firma eintragen (auch als Inhaber): abgelehnt", async () => {
    for (const role of ["owner", "manager", "employee"]) {
      const r = await denied(asUser(app, A.o.userId, (c) =>
        c.query("insert into memberships(company_id,user_id,role) values ($1,$2,$3)", [B.o.companyId, A.o.userId, role])));
      expect(r, role).toBe("db:42501");
    }
  });
  it("Andere Person in fremde Firma eintragen: abgelehnt", async () => {
    const r = await denied(asUser(app, A.o.userId, (c) =>
      c.query("insert into memberships(company_id,user_id,role) values ($1,$2,'employee')", [B.o.companyId, A.emp.userId])));
    expect(r).toBe("db:42501");
  });
  it("Einladung für andere E-Mail kann nicht zum Beitritt benutzt werden", async () => {
    // Einladung in B an jemand anderen; A-Inhaber versucht damit beizutreten
    await asUser(app, B.o.userId, (c) => createInvitation(c, B.o.userId, B.o.companyId, { email: "someone@else.test", role: "employee" }));
    const r = await denied(asUser(app, A.o.userId, (c) =>
      c.query("insert into memberships(company_id,user_id,role) values ($1,$2,'employee')", [B.o.companyId, A.o.userId])));
    expect(r).toBe("db:42501");
  });
  it("Abgelaufene Einladung berechtigt nicht zum Beitritt", async () => {
    const mail = "late@x.test";
    const late = await makeCompany("late", mail);
    await asUser(app, B.o.userId, (c) => createInvitation(c, B.o.userId, B.o.companyId, { email: mail, role: "employee" }));
    await admin.query("update invitations set expires_at = now() - interval '1 second' where email=$1", [mail]);
    const r = await denied(asUser(app, late.userId, (c) =>
      c.query("insert into memberships(company_id,user_id,role) values ($1,$2,'employee')", [B.o.companyId, late.userId])));
    expect(r).toBe("db:42501");
  });
  it("Einladung mit höherer Rolle als eingeladen: abgelehnt", async () => {
    const mail = "up@x.test";
    const up = await makeCompany("up", mail);
    await asUser(app, B.o.userId, (c) => createInvitation(c, B.o.userId, B.o.companyId, { email: mail, role: "employee" }));
    const r = await denied(asUser(app, up.userId, (c) =>
      c.query("insert into memberships(company_id,user_id,role) values ($1,$2,'owner')", [B.o.companyId, up.userId])));
    expect(r).toBe("db:42501");
  });
  it("Bestehende Firma nicht als 'neu gegründet' übernehmbar", async () => {
    const x = await makeCompany("x");
    const r = await denied(asUser(app, x.userId, (c) =>
      c.query("insert into memberships(company_id,user_id,role) values ($1,$2,'owner')", [B.o.companyId, x.userId])));
    expect(r).toBe("db:42501");
  });
  it("Ändern/Löschen fremder Daten trifft 0 Zeilen", async () => {
    const uid = A.o.userId;
    expect(await count(uid, "update companies set name='gehackt' where id=$1", [B.o.companyId])).toBe(0);
    expect(await count(uid, "update memberships set role='owner' where company_id=$1", [B.o.companyId])).toBe(0);
    expect(await count(uid, "delete from memberships where company_id=$1", [B.o.companyId])).toBe(0);
    expect(await count(uid, "delete from invitations where company_id=$1", [B.o.companyId])).toBe(0);
    expect(await count(uid, "delete from companies where id=$1", [B.o.companyId])).toBe(0);
    expect(await count(uid, "update users set name='x' where id=$1", [B.o.userId])).toBe(0);
    expect(await count(uid, "delete from passkeys where user_id=$1", [B.o.userId])).toBe(0);
    const still = await admin.query("select name from companies where id=$1", [B.o.companyId]);
    expect(still.rows[0].name).toBe("beta");
    expect((await admin.query("select 1 from memberships where company_id=$1", [B.o.companyId])).rowCount).toBe(3);
  });
  it("Service-Funktionen mit fremder Firma scheitern", async () => {
    const uid = A.o.userId;
    expect(await denied(asUser(app, uid, (c) => removeMember(c, uid, B.o.companyId, B.emp.userId)))).toBe("app:forbidden");
    expect(await denied(asUser(app, uid, (c) => changeRole(c, uid, B.o.companyId, B.emp.userId, "owner")))).toBe("app:forbidden");
    expect(await denied(asUser(app, uid, (c) => revokeInvitation(c, uid, B.o.companyId, "00000000-0000-0000-0000-000000000000")))).toBe("app:forbidden");
  });
});

describe("Rollen innerhalb der Firma (RLS)", () => {
  it("Mitarbeiter kann weder einladen, noch Rollen ändern, noch andere entfernen", async () => {
    const uid = A.emp.userId;
    expect((await asUser(app, uid, (c) => c.query("insert into invitations(company_id,email,role,token_hash,expires_at) values ($1,'q@x.test','employee','h2', now()+interval '1 day')", [A.o.companyId]).then(() => "ok", (e) => e.code)))).toBe("42501");
    expect(await count(uid, "update memberships set role='owner' where user_id=$1", [uid])).toBe(0);
    expect(await count(uid, "delete from memberships where user_id=$1", [A.mgr.userId])).toBe(0);
  });
  it("Leitung kann Inhaber weder entfernen noch befördern", async () => {
    const uid = A.mgr.userId;
    expect(await count(uid, "delete from memberships where user_id=$1", [A.o.userId])).toBe(0);
    expect(await count(uid, "update memberships set role='owner' where user_id=$1", [uid])).toBe(0);
  });
});

describe("Konfiguration der App-Rolle", () => {
  it("ist kein Superuser, umgeht RLS nicht, besitzt keine Tabellen", async () => {
    const r = await admin.query("select rolsuper, rolbypassrls from pg_roles where rolname='stundling_app'");
    expect(r.rows[0]).toEqual({ rolsuper: false, rolbypassrls: false });
    const owned = await admin.query("select 1 from pg_tables where schemaname='public' and tableowner='stundling_app'");
    expect(owned.rowCount).toBe(0);
  });
  it("RLS ist auf allen Mandantentabellen aktiv", async () => {
    const r = await admin.query(
      "select relname from pg_class where relname = any($1) and not relrowsecurity",
      [["users", "passkeys", "companies", "memberships", "invitations"]],
    );
    expect(r.rows).toEqual([]);
  });
  it("Passwort-Hashes sind über die App-Rolle nicht massenhaft lesbar", async () => {
    // Anmeldung nutzt gezielte Funktion; Tabellenzugriff ohne Kontext liefert nichts
    expect((await app.query("select password_hash from users")).rowCount).toBe(0);
  });
});
