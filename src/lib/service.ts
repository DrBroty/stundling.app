import type { Pool, PoolClient } from "pg";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { hashPassword, verifyPassword, newToken, hashToken } from "./crypto";
import { canChangeRole, canInvite, canRemove, type Role } from "./roles";

type Db = Pool | PoolClient;

export class AppError extends Error {
  constructor(public code: string, message: string) {
    super(message);
  }
}

export const SESSION_DAYS = 30;
export const INVITE_DAYS = 7;

export const emailSchema = z.string().trim().toLowerCase().email("Ungültige E-Mail-Adresse").max(254);
export const passwordSchema = z
  .string()
  .min(10, "Passwort: mindestens 10 Zeichen")
  .max(200, "Passwort ist zu lang");
const nameSchema = z.string().trim().min(1, "Name fehlt").max(100);

export function firstError(e: z.ZodError): string {
  return e.issues[0]?.message ?? "Ungültige Eingabe";
}

/** Setzt den Benutzerkontext für RLS (gilt nur bis Ende der Transaktion). */
export async function setUser(c: Db, userId: string) {
  await c.query("select set_config('app.user_id', $1, true)", [userId]);
}

async function inTx<T>(db: Db, fn: (c: Db) => Promise<T>): Promise<T> {
  if ("release" in db) return fn(db); // schon in einer Transaktion/Client
  const c = await (db as Pool).connect();
  try {
    await c.query("begin");
    const r = await fn(c);
    await c.query("commit");
    return r;
  } catch (e) {
    await c.query("rollback");
    throw e;
  } finally {
    c.release();
  }
}

function isUniqueViolation(e: unknown): boolean {
  return typeof e === "object" && e !== null && (e as { code?: string }).code === "23505";
}

export async function createSession(db: Db, userId: string, device = ""): Promise<{ token: string; expires: Date }> {
  const token = newToken();
  const expires = new Date(Date.now() + SESSION_DAYS * 86400_000);
  await db.query("insert into sessions(token_hash, user_id, expires_at, device) values ($1,$2,$3,$4)", [
    hashToken(token),
    userId,
    expires,
    device.slice(0, 80),
  ]);
  return { token, expires };
}

export async function deleteSession(db: Db, token: string) {
  await db.query("select auth_delete_session($1)", [hashToken(token)]);
}

export type SessionUser = { id: string; email: string; name: string };

export async function getSessionUser(db: Db, token: string): Promise<SessionUser | null> {
  const r = await db.query("select id, email, name from auth_session_user($1)", [hashToken(token)]);
  return r.rows[0] ?? null;
}

export async function registerOwner(
  db: Db,
  input: { email: string; name: string; password: string; companyName: string },
) {
  const p = z
    .object({
      email: emailSchema,
      name: nameSchema,
      password: passwordSchema,
      companyName: z.string().trim().min(1, "Firmenname fehlt").max(120),
    })
    .safeParse(input);
  if (!p.success) throw new AppError("invalid", firstError(p.error));
  const hash = await hashPassword(p.data.password);
  try {
    return await inTx(db, async (c) => {
      // IDs selbst erzeugen: unter RLS ist die neue Zeile erst nach dem Anlegen der Mitgliedschaft sichtbar.
      const userId = randomUUID();
      const companyId = randomUUID();
      await c.query("insert into users(id,email,name,password_hash) values ($1,$2,$3,$4)", [
        userId, p.data.email, p.data.name, hash,
      ]);
      await setUser(c, userId);
      await c.query("insert into companies(id,name) values ($1,$2)", [companyId, p.data.companyName]);
      await c.query("insert into memberships(company_id,user_id,role) values ($1,$2,'owner')", [companyId, userId]);
      return { userId, companyId };
    });
  } catch (e) {
    if (isUniqueViolation(e)) throw new AppError("email_taken", "Diese E-Mail ist bereits registriert");
    throw e;
  }
}

export async function loginWithPassword(db: Db, emailRaw: string, password: string): Promise<string> {
  const email = emailSchema.safeParse(emailRaw);
  const r = email.success
    ? await db.query("select id, password_hash from auth_user_by_email($1)", [email.data])
    : { rows: [] };
  const row = r.rows[0] as { id: string; password_hash: string | null } | undefined;
  const ok = await verifyPassword(password, row?.password_hash ?? null);
  if (!row || !ok) throw new AppError("bad_login", "E-Mail oder Passwort falsch");
  return row.id;
}

export type Membership = { companyId: string; companyName: string; role: Role };

export async function getMemberships(db: Db, userId: string): Promise<Membership[]> {
  const r = await db.query(
    `select m.company_id as "companyId", c.name as "companyName", m.role
     from memberships m join companies c on c.id=m.company_id
     where m.user_id=$1 order by m.created_at`,
    [userId],
  );
  return r.rows;
}

export async function requireRole(db: Db, userId: string, companyId: string): Promise<Role> {
  const r = await db.query("select role from memberships where user_id=$1 and company_id=$2", [userId, companyId]);
  if (!r.rows[0]) throw new AppError("forbidden", "Kein Zugriff");
  return r.rows[0].role;
}

export type Member = { userId: string; name: string; email: string; role: Role };

export async function listMembers(db: Db, companyId: string): Promise<Member[]> {
  const r = await db.query(
    `select u.id as "userId", u.name, u.email, m.role from memberships m join users u on u.id=m.user_id
     where m.company_id=$1 order by case m.role when 'owner' then 0 when 'manager' then 1 else 2 end, u.name`,
    [companyId],
  );
  return r.rows;
}

export type FormerMember = Member & { leftAt: Date };

/**
 * Ausgeschiedene Personen einer Firma (nur für Inhaber und Leitung, ohne E-Mail). Ihre Zeiten bleiben abrufbar (ArbZG § 16 Abs. 2).
 * `sinceDay`: nur Personen, die an diesem Tag oder später noch dabei waren.
 */
export async function listFormerMembers(db: Db, companyId: string, sinceDay?: string): Promise<FormerMember[]> {
  const r = await db.query(
    `select f.user_id as "userId", f.name || case when coalesce(s.personnel_no, '') <> '' then ' (Nr. ' || s.personnel_no || ')' else '' end as name,
            '' as email, f.role, f.left_at as "leftAt"
     from former_people($1) f left join member_settings s on s.company_id = $1 and s.user_id = f.user_id
     where $2::date is null or (f.left_at at time zone 'Europe/Berlin')::date >= $2::date`,
    [companyId, sinceDay ?? null],
  );
  return r.rows;
}

export type PendingInvite = { id: string; email: string; role: Role; expiresAt: Date };

export async function listInvitations(db: Db, companyId: string): Promise<PendingInvite[]> {
  const r = await db.query(
    `select id, email, role, expires_at as "expiresAt" from invitations
     where company_id=$1 and accepted_at is null and expires_at > now() order by created_at desc`,
    [companyId],
  );
  return r.rows;
}

export async function createInvitation(
  db: Db,
  actorId: string,
  companyId: string,
  input: { email: string; role: Role },
): Promise<{ token: string; email: string }> {
  const email = emailSchema.safeParse(input.email);
  if (!email.success) throw new AppError("invalid", firstError(email.error));
  const actorRole = await requireRole(db, actorId, companyId);
  if (!canInvite(actorRole, input.role)) throw new AppError("forbidden", "Keine Berechtigung für diese Rolle");
  const already = await db.query(
    "select 1 from memberships m join users u on u.id=m.user_id where m.company_id=$1 and u.email=$2",
    [companyId, email.data],
  );
  if (already.rows[0]) throw new AppError("already_member", "Diese Person ist schon Mitglied");
  // alte offene Einladung an dieselbe Adresse ersetzen
  await db.query("delete from invitations where company_id=$1 and email=$2 and accepted_at is null", [
    companyId,
    email.data,
  ]);
  const token = newToken();
  await db.query(
    `insert into invitations(company_id,email,role,token_hash,invited_by,expires_at)
     values ($1,$2,$3,$4,$5,now() + ($6 || ' days')::interval)`,
    [companyId, email.data, input.role, hashToken(token), actorId, String(INVITE_DAYS)],
  );
  return { token, email: email.data };
}

export async function revokeInvitation(db: Db, actorId: string, companyId: string, invitationId: string) {
  const role = await requireRole(db, actorId, companyId);
  const inv = await db.query("select role from invitations where id=$1 and company_id=$2 and accepted_at is null", [
    invitationId,
    companyId,
  ]);
  if (!inv.rows[0]) return;
  if (!canInvite(role, inv.rows[0].role)) throw new AppError("forbidden", "Keine Berechtigung");
  await db.query("delete from invitations where id=$1", [invitationId]);
}

export type InviteInfo = { companyName: string; email: string; role: Role; userExists: boolean };

export async function getInvitation(db: Db, token: string): Promise<(InviteInfo & { id: string; companyId: string }) | null> {
  const r = await db.query(
    `select id, company_id as "companyId", company_name as "companyName", email, role, user_exists as "userExists"
     from invitation_by_token($1)`,
    [hashToken(token)],
  );
  return r.rows[0] ?? null;
}

/** Eingeladene Person ist eingeloggt und nimmt an (E-Mail muss passen). */
export async function acceptInvitationAsUser(db: Db, token: string, userId: string) {
  return inTx(db, async (c) => {
    const inv = await getInvitation(c as Db, token);
    if (!inv) throw new AppError("invite_invalid", "Einladung ungültig oder abgelaufen");
    const u = await c.query("select email from users where id=$1", [userId]);
    if (u.rows[0]?.email !== inv.email)
      throw new AppError("wrong_user", `Diese Einladung gilt für ${inv.email}. Bitte mit dieser Adresse anmelden.`);
    await c.query(
      "insert into memberships(company_id,user_id,role) values ($1,$2,$3) on conflict do nothing",
      [inv.companyId, userId, inv.role],
    );
    await c.query("update invitations set accepted_at=now() where id=$1", [inv.id]);
    return inv.companyId;
  });
}

/** Neue Person: Konto wird mit der eingeladenen E-Mail angelegt. */
export async function acceptInvitationNewUser(
  db: Db,
  token: string,
  input: { name: string; password: string },
): Promise<{ userId: string; companyId: string }> {
  const p = z.object({ name: nameSchema, password: passwordSchema }).safeParse(input);
  if (!p.success) throw new AppError("invalid", firstError(p.error));
  const hash = await hashPassword(p.data.password);
  try {
    return await inTx(db, async (c) => {
      const inv = await getInvitation(c as Db, token);
      if (!inv) throw new AppError("invite_invalid", "Einladung ungültig oder abgelaufen");
      if (inv.userExists) throw new AppError("user_exists", "Für diese Adresse gibt es schon ein Konto. Bitte anmelden.");
      const userId = randomUUID();
      await c.query("insert into users(id,email,name,password_hash) values ($1,$2,$3,$4)", [
        userId, inv.email, p.data.name, hash,
      ]);
      await setUser(c, userId);
      await c.query("insert into memberships(company_id,user_id,role) values ($1,$2,$3)", [inv.companyId, userId, inv.role]);
      await c.query("update invitations set accepted_at=now() where id=$1", [inv.id]);
      return { userId, companyId: inv.companyId };
    });
  } catch (e) {
    if (isUniqueViolation(e)) throw new AppError("user_exists", "Für diese Adresse gibt es schon ein Konto. Bitte anmelden.");
    throw e;
  }
}

async function ownerCount(db: Db, companyId: string): Promise<number> {
  const r = await db.query("select count(*)::int as n from memberships where company_id=$1 and role='owner'", [companyId]);
  return r.rows[0].n;
}

export async function removeMember(db: Db, actorId: string, companyId: string, targetId: string) {
  const actor = await requireRole(db, actorId, companyId);
  const t = await db.query("select role from memberships where company_id=$1 and user_id=$2", [companyId, targetId]);
  if (!t.rows[0]) throw new AppError("not_found", "Mitglied nicht gefunden");
  const targetRole: Role = t.rows[0].role;
  const self = actorId === targetId;
  if (!self && !canRemove(actor, targetRole)) throw new AppError("forbidden", "Keine Berechtigung");
  if (targetRole === "owner" && (await ownerCount(db, companyId)) <= 1)
    throw new AppError("last_owner", "Der letzte Inhaber kann nicht entfernt werden");
  // Laufende Uhr, künftige Schichten, Tausche, offene Anträge und PIN räumt die Datenbank auf (Trigger memberships_left)
  await db.query("delete from memberships where company_id=$1 and user_id=$2", [companyId, targetId]);
}

export async function changeRole(db: Db, actorId: string, companyId: string, targetId: string, role: Role) {
  const actor = await requireRole(db, actorId, companyId);
  if (!canChangeRole(actor)) throw new AppError("forbidden", "Nur der Inhaber darf Rollen ändern");
  const t = await db.query("select role from memberships where company_id=$1 and user_id=$2", [companyId, targetId]);
  if (!t.rows[0]) throw new AppError("not_found", "Mitglied nicht gefunden");
  if (t.rows[0].role === "owner" && role !== "owner" && (await ownerCount(db, companyId)) <= 1)
    throw new AppError("last_owner", "Es muss mindestens ein Inhaber bleiben");
  await db.query("update memberships set role=$3 where company_id=$1 and user_id=$2", [companyId, targetId, role]);
}


export const RESET_MINUTES = 60;

/** Legt einen Reset-Token an. Gibt null zurück, wenn es die Adresse nicht gibt (Aufrufer verrät das nie nach außen). */
export async function createPasswordReset(db: Db, emailRaw: string): Promise<{ token: string; email: string } | null> {
  const email = emailSchema.safeParse(emailRaw);
  if (!email.success) return null;
  const u = await db.query("select id from auth_user_by_email($1)", [email.data]);
  const userId: string | undefined = u.rows[0]?.id;
  if (!userId) return null;
  await db.query("delete from password_resets where user_id=$1", [userId]);
  const token = newToken();
  await db.query(
    "insert into password_resets(token_hash,user_id,expires_at) values ($1,$2, now() + ($3 || ' minutes')::interval)",
    [hashToken(token), userId, String(RESET_MINUTES)],
  );
  return { token, email: email.data };
}

export async function isResetTokenValid(db: Db, token: string): Promise<boolean> {
  const r = await db.query(
    "select 1 from password_resets where token_hash=$1 and used_at is null and expires_at > now()",
    [hashToken(token)],
  );
  return r.rows.length > 0;
}

/** Setzt das Passwort, macht den Token unbrauchbar und beendet alle Sitzungen. */
export async function resetPassword(db: Db, token: string, newPassword: string) {
  const p = passwordSchema.safeParse(newPassword);
  if (!p.success) throw new AppError("invalid", firstError(p.error));
  const hash = await hashPassword(p.data);
  await inTx(db, async (c) => {
    const r = await c.query(
      `update password_resets set used_at=now()
       where token_hash=$1 and used_at is null and expires_at > now() returning user_id`,
      [hashToken(token)],
    );
    const userId: string | undefined = r.rows[0]?.user_id;
    if (!userId) throw new AppError("reset_invalid", "Link ungültig oder abgelaufen");
    await setUser(c, userId);
    const u = await c.query("update users set password_hash=$2 where id=$1", [userId, hash]);
    if (u.rowCount !== 1) throw new AppError("reset_invalid", "Link ungültig oder abgelaufen");
    await c.query("delete from sessions where user_id=$1", [userId]);
    await c.query("delete from password_resets where user_id=$1", [userId]);
  });
}
