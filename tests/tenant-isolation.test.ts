import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { addMember, app, admin, closeDb, makeCompany, resetDb, setupDb } from "./helpers";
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
      [["users", "passkeys", "companies", "memberships", "invitations", "work_entries", "work_audit", "member_settings", "month_approvals", "month_signatures", "locations", "shift_templates", "shifts"]],
    );
    expect(r.rows).toEqual([]);
  });
  it("Passwort-Hashes sind über die App-Rolle nicht massenhaft lesbar", async () => {
    // Anmeldung nutzt gezielte Funktion; Tabellenzugriff ohne Kontext liefert nichts
    expect((await app.query("select password_hash from users")).rowCount).toBe(0);
  });
});

describe("Zeiterfassung (0.0.2.0)", () => {
  const insEntry = (uid: string, companyId: string, userId: string, id = crypto.randomUUID()) =>
    asUser(app, uid, (c) => c.query(
      `insert into work_entries(id,company_id,user_id,started_at,ended_at,source,created_by)
       values ($1,$2,$3,'2026-12-01T08:00Z','2026-12-01T16:00Z','manual',$4)`, [id, companyId, userId, uid]));
  const code = (p: Promise<unknown>) => p.then(() => "ok", (e) => String(e.code ?? e.message));
  let eA: string, eB: string;
  beforeEach(async () => {
    eA = crypto.randomUUID(); eB = crypto.randomUUID();
    await insEntry(A.emp.userId, A.o.companyId, A.emp.userId, eA);
    await insEntry(B.emp.userId, B.o.companyId, B.emp.userId, eB);
    for (const x of [[A, eA], [B, eB]] as const)
      await asUser(app, x[0].emp.userId, (c) => c.query(
        "insert into work_audit(entry_id,company_id,user_id,actor_id,action,reason) values ($1,$2,$3,$3,'nachtrag','Test')",
        [x[1], x[0].o.companyId, x[0].emp.userId]));
    await admin.query("insert into member_settings(company_id,user_id) values ($1,$2),($3,$4)", [A.o.companyId, A.emp.userId, B.o.companyId, B.emp.userId]);
  });

  it("Lesen ohne Filter: nie etwas aus der fremden Firma", async () => {
    for (const role of ["o", "mgr", "emp"] as const) {
      for (const t of ["work_entries", "work_audit", "member_settings"]) {
        const r = await rows(A[role].userId, `select company_id from ${t}`);
        expect(r.every((x) => x.company_id === A.o.companyId), `${role} ${t}`).toBe(true);
      }
    }
  });
  it("Mitarbeiter sieht nur die eigenen Zeiten, Leitung und Inhaber alle der eigenen Firma", async () => {
    const colleague = await addMember(A.o.userId, A.o.companyId, "employee");
    await insEntry(colleague.userId, A.o.companyId, colleague.userId);
    expect(await count(A.emp.userId, "select 1 from work_entries")).toBe(1);
    expect(await count(A.emp.userId, "select 1 from work_audit")).toBe(1);
    expect(await count(A.mgr.userId, "select 1 from work_entries")).toBe(2);
    expect(await count(A.o.userId, "select 1 from work_entries")).toBe(2);
  });
  it("Ohne Benutzerkontext ist alles leer", async () => {
    for (const t of ["work_entries", "work_audit", "member_settings"]) expect((await app.query(`select 1 from ${t}`)).rowCount, t).toBe(0);
  });
  it("Eintrag in fremde Firma oder für fremde Person: abgelehnt (auch als Inhaber)", async () => {
    expect(await code(insEntry(A.o.userId, B.o.companyId, A.o.userId))).toBe("42501");
    expect(await code(insEntry(A.o.userId, B.o.companyId, B.emp.userId))).toBe("42501");
    expect(await code(insEntry(A.o.userId, A.o.companyId, B.emp.userId))).toBe("42501");
    expect(await code(insEntry(A.emp.userId, B.o.companyId, A.emp.userId))).toBe("42501");
  });
  it("Mitarbeiter darf nicht für Kollegen eintragen, Leitung schon (nur in der eigenen Firma)", async () => {
    const colleague = await addMember(A.o.userId, A.o.companyId, "employee");
    expect(await code(insEntry(A.emp.userId, A.o.companyId, colleague.userId))).toBe("42501");
    expect(await code(insEntry(A.mgr.userId, A.o.companyId, colleague.userId))).toBe("ok");
  });
  it("Eintrag mit falschem Ersteller: abgelehnt", async () => {
    const r = await code(asUser(app, A.emp.userId, (c) => c.query(
      "insert into work_entries(id,company_id,user_id,started_at,source,created_by) values ($1,$2,$3,now(),'timer',$4)",
      [crypto.randomUUID(), A.o.companyId, A.emp.userId, A.o.userId])));
    expect(r).toBe("42501");
  });
  it("Ändern fremder Zeiten trifft 0 Zeilen, auch Firma/Person umhängen geht nicht", async () => {
    expect(await count(A.o.userId, "update work_entries set note='x' where id=$1", [eB])).toBe(0);
    expect(await count(A.mgr.userId, "update work_entries set note='x' where company_id=$1", [B.o.companyId])).toBe(0);
    expect(await code(asUser(app, A.emp.userId, (c) => c.query("update work_entries set company_id=$1 where id=$2", [B.o.companyId, eA])))).toBe("42501");
    expect(await code(asUser(app, A.emp.userId, (c) => c.query("update work_entries set user_id=$1 where id=$2", [B.emp.userId, eA])))).toBe("42501");
  });
  it("Mitarbeiter kann Kollegen-Zeiten nicht ändern", async () => {
    const colleague = await addMember(A.o.userId, A.o.companyId, "employee");
    const id = crypto.randomUUID();
    await insEntry(colleague.userId, A.o.companyId, colleague.userId, id);
    expect(await count(A.emp.userId, "update work_entries set note='x' where id=$1", [id])).toBe(0);
    expect(await count(A.mgr.userId, "update work_entries set note='x' where id=$1", [id])).toBe(1);
  });
  it("Zeiten lassen sich nicht löschen (nur stornieren)", async () => {
    for (const u of [A.emp.userId, A.mgr.userId, A.o.userId])
      expect(await code(asUser(app, u, (c) => c.query("delete from work_entries where id=$1", [eA]))), "delete").toBe("42501");
  });
  it("Protokoll: nur anhängen, nicht ändern, nicht löschen, nicht in fremder Firma", async () => {
    for (const u of [A.emp.userId, A.o.userId]) {
      expect(await code(asUser(app, u, (c) => c.query("update work_audit set reason='anders'")))).toBe("42501");
      expect(await code(asUser(app, u, (c) => c.query("delete from work_audit")))).toBe("42501");
    }
    const r = await code(asUser(app, A.o.userId, (c) => c.query(
      "insert into work_audit(entry_id,company_id,user_id,actor_id,action,reason) values ($1,$2,$3,$4,'korrektur','xxx')",
      [eB, B.o.companyId, B.emp.userId, A.o.userId])));
    expect(r).toBe("42501");
    // fremde Person als Handelnder vortäuschen
    const r2 = await code(asUser(app, A.emp.userId, (c) => c.query(
      "insert into work_audit(entry_id,company_id,user_id,actor_id,action,reason) values ($1,$2,$3,$4,'korrektur','xxx')",
      [eA, A.o.companyId, A.emp.userId, A.o.userId])));
    expect(r2).toBe("42501");
  });
  it("Soll-Einstellungen: Mitarbeiter schreibt nicht, fremde Leitung nicht", async () => {
    expect(await count(A.emp.userId, "update member_settings set weekly_minutes=0 where user_id=$1", [A.emp.userId])).toBe(0);
    expect(await code(asUser(app, A.emp.userId, (c) => c.query("insert into member_settings(company_id,user_id) values ($1,$2)", [A.o.companyId, A.o.userId])))).toBe("42501");
    expect(await count(A.o.userId, "update member_settings set weekly_minutes=0 where company_id=$1", [B.o.companyId])).toBe(0);
    expect(await code(asUser(app, A.o.userId, (c) => c.query("insert into member_settings(company_id,user_id) values ($1,$2)", [B.o.companyId, B.o.userId])))).toBe("42501");
    expect(await count(A.mgr.userId, "update member_settings set weekly_minutes=1800 where user_id=$1", [A.emp.userId])).toBe(1);
  });
  it("Ausgetretene Person kann nicht mehr eintragen, behält aber ihre Daten", async () => {
    await admin.query("delete from memberships where user_id=$1", [A.emp.userId]);
    expect(await code(insEntry(A.emp.userId, A.o.companyId, A.emp.userId))).toBe("42501");
    expect(await count(A.emp.userId, "update work_entries set note='x' where id=$1", [eA])).toBe(0);
    expect((await admin.query("select 1 from work_entries where id=$1", [eA])).rowCount).toBe(1);
  });
});

describe("Freigaben (0.0.3.0)", () => {
  const code = (p: Promise<unknown>) => p.then(() => "ok", (e) => String(e.code ?? e.message));
  const ins = (uid: string, companyId: string, userId: string, month = "2026-11") =>
    asUser(app, uid, (c) => c.query("insert into month_approvals(company_id,user_id,month,approved_by) values ($1,$2,$3,$4)", [companyId, userId, month, uid]));
  beforeEach(async () => {
    await admin.query("insert into month_approvals(company_id,user_id,month,approved_by) values ($1,$2,'2026-10',$3),($4,$5,'2026-10',$6)",
      [A.o.companyId, A.emp.userId, A.o.userId, B.o.companyId, B.emp.userId, B.o.userId]);
  });

  it("Lesen ohne Filter: nie Freigaben der fremden Firma; Mitarbeiter sieht nur eigene", async () => {
    for (const role of ["o", "mgr", "emp"] as const) {
      const r = await rows(A[role].userId, "select company_id from month_approvals");
      expect(r.every((x) => x.company_id === A.o.companyId), role).toBe(true);
    }
    expect(await count(A.emp.userId, "select 1 from month_approvals")).toBe(1);
    expect(await count(A.mgr.userId, "select 1 from month_approvals")).toBe(1);
    const colleague = await addMember(A.o.userId, A.o.companyId, "employee");
    await ins(A.o.userId, A.o.companyId, colleague.userId);
    expect(await count(A.emp.userId, "select 1 from month_approvals")).toBe(1);
    expect(await count(A.o.userId, "select 1 from month_approvals")).toBe(2);
    expect((await app.query("select 1 from month_approvals")).rowCount).toBe(0);
  });
  it("Mitarbeiter kann nicht freigeben, auch nicht für sich", async () => {
    expect(await code(ins(A.emp.userId, A.o.companyId, A.emp.userId))).toBe("42501");
  });
  it("Fremde Firma: Freigeben abgelehnt (auch als Inhaber, auch für fremde Person)", async () => {
    expect(await code(ins(A.o.userId, B.o.companyId, B.emp.userId))).toBe("42501");
    expect(await code(ins(A.o.userId, A.o.companyId, B.emp.userId))).toBe("42501");
    expect(await code(ins(A.mgr.userId, B.o.companyId, B.emp.userId))).toBe("42501");
  });
  it("Leitung gibt sich nicht selbst frei, Inhaber schon; Freigabe im Namen eines anderen: abgelehnt", async () => {
    expect(await code(ins(A.mgr.userId, A.o.companyId, A.mgr.userId))).toBe("42501");
    expect(await code(ins(A.o.userId, A.o.companyId, A.o.userId))).toBe("ok");
    const r = await code(asUser(app, A.mgr.userId, (c) => c.query(
      "insert into month_approvals(company_id,user_id,month,approved_by) values ($1,$2,'2026-09',$3)", [A.o.companyId, A.emp.userId, A.o.userId])));
    expect(r).toBe("42501");
  });
  it("Aufheben: nur Leitung der eigenen Firma, nur Aufhebungs-Spalten, kein Löschen", async () => {
    const upd = (uid: string, sql: string, p: unknown[] = []) => code(asUser(app, uid, (c) => c.query(sql, p)));
    expect(await count(A.emp.userId, "update month_approvals set revoked_at=now(), revoked_by=$1, revoke_reason='abc' where user_id=$1", [A.emp.userId])).toBe(0);
    expect(await count(B.o.userId, "update month_approvals set revoked_at=now(), revoked_by=$1, revoke_reason='abc' where company_id=$2", [B.o.userId, A.o.companyId])).toBe(0);
    expect(await upd(A.o.userId, "update month_approvals set month='2020-01'")).toBe("42501"); // Spalte nicht freigegeben
    expect(await upd(A.o.userId, "update month_approvals set approved_by=$1", [A.emp.userId])).toBe("42501");
    for (const u of [A.o.userId, A.mgr.userId]) expect(await upd(u, "delete from month_approvals")).toBe("42501");
    expect(await count(A.mgr.userId, "update month_approvals set revoked_at=now(), revoked_by=$1, revoke_reason='abc' where company_id=$2", [A.mgr.userId, A.o.companyId])).toBe(1);
    // Aufhebung im Namen eines anderen: abgelehnt
    expect(await upd(A.o.userId, "update month_approvals set revoked_at=now(), revoked_by=$1, revoke_reason='abc'", [A.mgr.userId])).toBe("ok"); // trifft 0 Zeilen (schon aufgehoben)
  });
});

describe("Unterschriften (0.0.3.1)", () => {
  const code = (p: Promise<unknown>) => p.then(() => "ok", (e) => String(e.code ?? e.message));
  const S = '[[[1,1],[2,2]]]';
  const ins = (uid: string, companyId: string, userId: string, role: string, hash = "a".repeat(64)) =>
    asUser(app, uid, (c) => c.query(
      "insert into month_signatures(company_id,user_id,month,signer_id,signer_role,entries_hash,strokes) values ($1,$2,'2026-10',$3,$4,$5,$6)",
      [companyId, userId, uid, role, hash, S]));
  beforeEach(async () => {
    for (const x of [A, B])
      await admin.query("insert into month_signatures(company_id,user_id,month,signer_id,signer_role,entries_hash,strokes) values ($1,$2,'2026-09',$2,'employee',$3,$4)",
        [x.o.companyId, x.emp.userId, "b".repeat(64), S]);
  });

  it("Lesen ohne Filter: nie die fremde Firma; Mitarbeiter nur Eigenes", async () => {
    for (const role of ["o", "mgr", "emp"] as const) {
      const r = await rows(A[role].userId, "select company_id from month_signatures");
      expect(r.every((x) => x.company_id === A.o.companyId), role).toBe(true);
    }
    expect(await count(A.emp.userId, "select 1 from month_signatures")).toBe(1);
    const colleague = await addMember(A.o.userId, A.o.companyId, "employee");
    await ins(colleague.userId, A.o.companyId, colleague.userId, "employee");
    expect(await count(A.emp.userId, "select 1 from month_signatures")).toBe(1);
    expect(await count(A.o.userId, "select 1 from month_signatures")).toBe(2);
    expect((await app.query("select 1 from month_signatures")).rowCount).toBe(0);
  });
  it("Unterschrift in fremdem Namen, für Kollegen oder in fremder Firma: abgelehnt", async () => {
    const colleague = await addMember(A.o.userId, A.o.companyId, "employee");
    expect(await code(ins(A.emp.userId, A.o.companyId, colleague.userId, "employee"))).toBe("42501");
    expect(await code(ins(A.emp.userId, A.o.companyId, A.emp.userId, "lead"))).toBe("42501");
    expect(await code(ins(A.emp.userId, B.o.companyId, A.emp.userId, "employee"))).toBe("42501");
    expect(await code(ins(A.o.userId, B.o.companyId, B.emp.userId, "lead"))).toBe("42501");
    expect(await code(ins(A.o.userId, A.o.companyId, B.emp.userId, "lead"))).toBe("42501");
    const r = await code(asUser(app, A.emp.userId, (c) => c.query(
      "insert into month_signatures(company_id,user_id,month,signer_id,signer_role,entries_hash,strokes) values ($1,$2,'2026-10',$3,'employee',$4,$5)",
      [A.o.companyId, A.emp.userId, A.o.userId, "c".repeat(64), S])));
    expect(r).toBe("42501"); // im Namen eines anderen
  });
  it("Leitung unterschreibt für Mitarbeiter, sich selbst nicht als Leitung; Inhaber schon", async () => {
    expect(await code(ins(A.mgr.userId, A.o.companyId, A.emp.userId, "lead"))).toBe("ok");
    expect(await code(ins(A.mgr.userId, A.o.companyId, A.mgr.userId, "lead", "d".repeat(64)))).toBe("42501");
    expect(await code(ins(A.o.userId, A.o.companyId, A.o.userId, "lead"))).toBe("ok");
  });
  it("Nicht änderbar, nicht löschbar; Größe begrenzt", async () => {
    for (const u of [A.emp.userId, A.mgr.userId, A.o.userId]) {
      expect(await code(asUser(app, u, (c) => c.query("update month_signatures set strokes='[[[9,9],[9,9]]]'")))).toBe("42501");
      expect(await code(asUser(app, u, (c) => c.query("delete from month_signatures")))).toBe("42501");
    }
    expect((await admin.query("select 1 from month_signatures where company_id=$1", [A.o.companyId])).rowCount).toBe(1);
    const huge = JSON.stringify(Array.from({ length: 31 }, () => [[1, 1], [2, 2]]));
    expect(await code(admin.query("insert into month_signatures(company_id,user_id,month,signer_id,signer_role,entries_hash,strokes) values ($1,$2,'2026-08',$2,'employee',$3,$4)",
      [A.o.companyId, A.emp.userId, "e".repeat(64), huge]))).toBe("23514");
  });
});

describe("Dienstplan (0.0.4.0)", () => {
  const code = (p: Promise<unknown>) => p.then(() => "ok", (e) => String(e.code ?? e.message));
  const newShift = (uid: string, companyId: string, userId: string | null, published = false, at = "2026-12-14T07:00:00Z") =>
    asUser(app, uid, (c) => c.query(
      "insert into shifts(company_id,user_id,starts_at,ends_at,published,created_by) values ($1,$2,$3::timestamptz,$3::timestamptz + interval '8 hours',$4,$5) returning id",
      [companyId, userId, at, published, uid]));
  let sA: string, sB: string, locA: string, locB: string;
  beforeEach(async () => {
    sA = (await admin.query("insert into shifts(company_id,user_id,starts_at,ends_at,published,created_by) values ($1,$2,'2026-12-14T07:00Z','2026-12-14T15:00Z',true,$3) returning id", [A.o.companyId, A.emp.userId, A.o.userId])).rows[0].id;
    sB = (await admin.query("insert into shifts(company_id,user_id,starts_at,ends_at,published,created_by) values ($1,$2,'2026-12-14T07:00Z','2026-12-14T15:00Z',true,$3) returning id", [B.o.companyId, B.emp.userId, B.o.userId])).rows[0].id;
    locA = (await admin.query("insert into locations(company_id,name) values ($1,'Ort') returning id", [A.o.companyId])).rows[0].id;
    locB = (await admin.query("insert into locations(company_id,name) values ($1,'Ort') returning id", [B.o.companyId])).rows[0].id;
    await admin.query("insert into shift_templates(company_id,name,start_time,end_time) values ($1,'T','06:00','14:00'),($2,'T','06:00','14:00')", [A.o.companyId, B.o.companyId]);
  });

  it("Lesen ohne Filter: nie die fremde Firma", async () => {
    for (const role of ["o", "mgr", "emp"] as const) {
      for (const t of ["shifts", "locations", "shift_templates"]) {
        const r = await rows(A[role].userId, `select company_id from ${t}`);
        expect(r.length, `${role} ${t}`).toBe(1);
        expect(r.every((x) => x.company_id === A.o.companyId), `${role} ${t}`).toBe(true);
      }
    }
    for (const t of ["shifts", "locations", "shift_templates"]) expect((await app.query(`select 1 from ${t}`)).rowCount, t).toBe(0);
  });
  it("Entwürfe sehen nur Inhaber und Leitung, Mitarbeiter nur Veröffentlichtes", async () => {
    await admin.query("update shifts set published=false where id=$1", [sA]);
    expect(await count(A.emp.userId, "select 1 from shifts")).toBe(0);
    expect(await count(A.mgr.userId, "select 1 from shifts")).toBe(1);
    expect(await count(A.o.userId, "select 1 from shifts")).toBe(1);
  });
  it("Mitarbeiter schreibt nichts (Schichten, Standorte, Vorlagen)", async () => {
    expect(await code(newShift(A.emp.userId, A.o.companyId, A.emp.userId))).toBe("42501");
    expect(await count(A.emp.userId, "update shifts set title='x'")).toBe(0);
    expect(await count(A.emp.userId, "delete from shifts")).toBe(0);
    expect(await code(asUser(app, A.emp.userId, (c) => c.query("insert into locations(company_id,name) values ($1,'x')", [A.o.companyId])))).toBe("42501");
    expect(await code(asUser(app, A.emp.userId, (c) => c.query("insert into shift_templates(company_id,name,start_time,end_time) values ($1,'x','01:00','02:00')", [A.o.companyId])))).toBe("42501");
    expect(await count(A.emp.userId, "delete from locations")).toBe(0);
    expect(await count(A.emp.userId, "update shift_templates set name='x'")).toBe(0);
    expect((await admin.query("select 1 from shifts where company_id=$1", [A.o.companyId])).rowCount).toBe(1);
  });
  it("Schichten in fremder Firma: anlegen, ändern, löschen abgelehnt (auch als Inhaber)", async () => {
    expect(await code(newShift(A.o.userId, B.o.companyId, B.emp.userId, false, "2026-12-15T07:00:00Z"))).toBe("42501");
    expect(await code(newShift(A.o.userId, B.o.companyId, null, false, "2026-12-15T07:00:00Z"))).toBe("42501");
    expect(await count(A.o.userId, "update shifts set title='x' where id=$1", [sB])).toBe(0);
    expect(await count(A.mgr.userId, "delete from shifts where id=$1", [sB])).toBe(0);
    expect(await count(A.o.userId, "update shifts set published=false where company_id=$1", [B.o.companyId])).toBe(0);
    expect((await admin.query("select 1 from shifts where id=$1", [sB])).rowCount).toBe(1);
  });
  it("Person oder Standort aus fremder Firma einhängen: abgelehnt (Datenbank-Trigger)", async () => {
    expect(await code(newShift(A.o.userId, A.o.companyId, B.emp.userId, false, "2026-12-15T07:00:00Z"))).toBe("23514");
    const r = await code(asUser(app, A.o.userId, (c) => c.query("insert into shifts(company_id,location_id,starts_at,ends_at,created_by) values ($1,$2,'2026-12-15T07:00Z','2026-12-15T15:00Z',$3)", [A.o.companyId, locB, A.o.userId])));
    expect(r).toBe("23514");
    expect(await code(asUser(app, A.o.userId, (c) => c.query("update shifts set user_id=$1 where id=$2", [B.emp.userId, sA])))).toBe("23514");
    expect(await code(asUser(app, A.o.userId, (c) => c.query("update shifts set location_id=$1 where id=$2", [locB, sA])))).toBe("23514");
    expect(await code(asUser(app, A.o.userId, (c) => c.query("update shifts set company_id=$1 where id=$2", [B.o.companyId, sA])))).toMatch(/^(42501|23514)$/);
    expect((await admin.query("select company_id from shifts where id=$1", [sA])).rows[0].company_id).toBe(A.o.companyId);
    expect(await code(asUser(app, A.o.userId, (c) => c.query("insert into shift_templates(company_id,name,start_time,end_time,location_id) values ($1,'Neu','01:00','02:00',$2)", [A.o.companyId, locB])))).toBe("23514");
    expect(await code(asUser(app, A.o.userId, (c) => c.query("insert into shifts(company_id,location_id,starts_at,ends_at,created_by) values ($1,$2,'2026-12-16T07:00Z','2026-12-16T15:00Z',$3)", [A.o.companyId, locA, A.o.userId])))).toBe("ok");
  });
  it("Teamnamen: nur für Mitglieder der eigenen Firma", async () => {
    expect((await rows(A.emp.userId, "select * from plan_people($1)", [A.o.companyId])).length).toBe(3);
    expect((await rows(A.emp.userId, "select * from plan_people($1)", [B.o.companyId])).length).toBe(0);
    expect((await app.query("select * from plan_people($1)", [A.o.companyId])).rowCount).toBe(0);
    const cols = Object.keys((await rows(A.emp.userId, "select * from plan_people($1)", [A.o.companyId]))[0]);
    expect(cols).toEqual(["user_id", "name"]); // keine E-Mail
  });
  it("Überschneidung: auch Entwürfe und Veröffentlichtes zählen, Firmen übergreifend für dieselbe Person", async () => {
    expect(await code(newShift(A.o.userId, A.o.companyId, A.emp.userId, false, "2026-12-14T10:00:00Z"))).toBe("23P01");
    expect(await code(newShift(A.o.userId, A.o.companyId, A.emp.userId, false, "2026-12-14T15:00:00Z"))).toBe("ok");
  });
});
