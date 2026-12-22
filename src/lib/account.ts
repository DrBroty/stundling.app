import { loadPii, savePii } from "./pii";
import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import { listAbsences } from "./absence";
import { endBilling } from "./billing";
import { hashPassword, hashToken, newToken, verifyPassword } from "./crypto";
import { AppError, emailSchema, firstError, passwordSchema } from "./service";

type Db = Pool | PoolClient;

export const EMAIL_CHANGE_HOURS = 24;
const nameSchema = z.string().trim().min(1, "Name fehlt").max(100, "Name ist zu lang");

/** Kurze Beschriftung eines Geräts aus dem User-Agent, z. B. „Firefox auf Windows“. Keine IP-Adresse. */
export function deviceLabel(ua: string | null | undefined): string {
  if (!ua) return "Unbekanntes Gerät";
  const browser = /Edg\//.test(ua) ? "Edge" : /OPR\/|Opera/.test(ua) ? "Opera" : /Firefox\//.test(ua) ? "Firefox"
    : /Chrome\/|CriOS\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const os = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android"
    : /Windows/.test(ua) ? "Windows" : /Mac OS X|Macintosh/.test(ua) ? "macOS" : /Linux|X11/.test(ua) ? "Linux" : "";
  return os ? `${browser} auf ${os}` : browser;
}

const profileSchema = z.object({
  name: nameSchema,
  street: z.string().trim().max(120, "Straße ist zu lang"),
  zip: z.string().trim().max(10, "PLZ ist zu lang"),
  city: z.string().trim().max(80, "Ort ist zu lang"),
  phone: z.string().trim().max(40, "Telefon ist zu lang"),
  birthday: z.string().trim().refine((d) => d === "" || (/^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d)) && d >= "1900-01-01" && d <= new Date().toISOString().slice(0, 10)), "Geburtsdatum ungültig"),
});
export type Profile = z.infer<typeof profileSchema>;

/** Persönliche Daten der angemeldeten Person. Leitung und Inhaber ihrer Firmen sehen sie. */
export async function updateProfile(db: Db, userId: string, input: Profile) {
  const p = profileSchema.safeParse(input);
  if (!p.success) throw new AppError("invalid", firstError(p.error));
  await db.query("update users set name=$2 where id=$1", [userId, p.data.name]);
  await savePii(db, userId, { street: p.data.street, zip: p.data.zip, city: p.data.city, phone: p.data.phone, birthday: p.data.birthday || null });
}

export async function getProfile(db: Db, userId: string): Promise<Profile> {
  const r = await db.query("select name from users where id=$1", [userId]);
  const x = r.rows[0];
  const pii = (await loadPii(db, userId))!;
  return { name: x.name, street: pii.street, zip: pii.zip, city: pii.city, phone: pii.phone, birthday: pii.birthday ?? "" };
}

export async function updateName(db: Db, userId: string, nameRaw: string) {
  const n = nameSchema.safeParse(nameRaw);
  if (!n.success) throw new AppError("invalid", firstError(n.error));
  await db.query("update users set name=$2 where id=$1", [userId, n.data]);
}

export async function checkPassword(db: Db, userId: string, password: string) {
  const r = await db.query("select password_hash from users where id=$1", [userId]);
  const ok = await verifyPassword(password, (r.rows[0]?.password_hash as string | null) ?? null);
  if (!ok) throw new AppError("bad_password", "Aktuelles Passwort ist falsch");
}

/** Ändert das Passwort. Alle anderen Geräte werden abgemeldet, dieses (keepSessionId) bleibt. */
export async function changePassword(db: Db, userId: string, current: string, next: string, keepSessionId: string | null) {
  const p = passwordSchema.safeParse(next);
  if (!p.success) throw new AppError("invalid", firstError(p.error));
  await checkPassword(db, userId, current);
  await db.query("update users set password_hash=$2 where id=$1", [userId, await hashPassword(p.data)]);
  await db.query("delete from sessions where user_id=$1 and ($2::uuid is null or id <> $2)", [userId, keepSessionId]);
  await db.query("delete from password_resets where user_id=$1", [userId]);
}

/**
 * E-Mail-Wechsel, Schritt 1: Passwort prüfen, Link an die NEUE Adresse.
 * Gibt null zurück, wenn die Adresse schon vergeben ist (der Aufrufer verrät das nicht nach außen).
 */
export async function requestEmailChange(db: Db, userId: string, newEmailRaw: string, password: string): Promise<{ token: string; email: string; oldEmail: string } | null> {
  const e = emailSchema.safeParse(newEmailRaw);
  if (!e.success) throw new AppError("invalid", firstError(e.error));
  await checkPassword(db, userId, password);
  const me = await db.query("select email from users where id=$1", [userId]);
  const oldEmail: string = me.rows[0].email;
  if (e.data === oldEmail) throw new AppError("invalid", "Das ist schon Ihre E-Mail-Adresse");
  const taken = await db.query("select 1 from auth_user_by_email($1)", [e.data]);
  if (taken.rows[0]) return null;
  await db.query("delete from email_changes where user_id=$1", [userId]);
  const token = newToken();
  await db.query(
    "insert into email_changes(token_hash,user_id,new_email,expires_at) values ($1,$2,$3, now() + ($4 || ' hours')::interval)",
    [hashToken(token), userId, e.data, String(EMAIL_CHANGE_HOURS)],
  );
  return { token, email: e.data, oldEmail };
}

/** Schritt 2: Link bestätigt. Nur die angemeldete Person selbst kann bestätigen. */
export async function confirmEmailChange(db: Db, userId: string, token: string): Promise<{ email: string; oldEmail: string }> {
  const r = await db.query(
    "delete from email_changes where token_hash=$1 and user_id=$2 and expires_at > now() returning new_email",
    [hashToken(token), userId],
  );
  const email: string | undefined = r.rows[0]?.new_email;
  if (!email) throw new AppError("link_invalid", "Link ungültig oder abgelaufen");
  const me = await db.query("select email from users where id=$1", [userId]);
  try {
    await db.query("update users set email=$2 where id=$1", [userId, email]);
  } catch (err) {
    if ((err as { code?: string }).code === "23505") throw new AppError("email_taken", "Diese Adresse ist inzwischen vergeben");
    throw err;
  }
  return { email, oldEmail: me.rows[0].email };
}

export type DeviceSession = { id: string; device: string; createdAt: Date; current: boolean };

export async function listSessions(db: Db, userId: string, currentToken: string | null): Promise<DeviceSession[]> {
  const cur = currentToken ? hashToken(currentToken) : "";
  const r = await db.query(
    `select id, device, created_at as "createdAt", token_hash = $2 as current
     from sessions where user_id=$1 and expires_at > now() order by created_at desc`,
    [userId, cur],
  );
  return r.rows;
}

export async function revokeSession(db: Db, userId: string, sessionId: string) {
  if (!/^[0-9a-f-]{36}$/.test(sessionId)) return;
  await db.query("delete from sessions where user_id=$1 and id=$2", [userId, sessionId]);
}

/** Meldet alle anderen Geräte ab. */
export async function revokeOtherSessions(db: Db, userId: string, currentToken: string | null) {
  await db.query("delete from sessions where user_id=$1 and token_hash <> $2", [userId, currentToken ? hashToken(currentToken) : ""]);
}

/**
 * Konto löschen (DSGVO). Die Person wird anonymisiert, nicht aus der Datenbank gelöscht:
 * Arbeitszeitnachweise gehören der Firma und müssen aufbewahrt werden (ArbZG § 16 Abs. 2).
 * Name, E-Mail, Passwort, Passkeys, Geräte, Push-Abos und offene Links verschwinden, die Mitgliedschaften enden.
 * Alleiniger Inhaber einer Firma mit weiteren Mitgliedern: erst Inhaberschaft übergeben.
 * Alleiniges Mitglied einer Firma: die Firma wird mit gelöscht.
 */
export async function deleteAccount(db: Db, userId: string, password: string): Promise<{ companiesDeleted: number }> {
  await checkPassword(db, userId, password);
  const blocked = await db.query(
    `select c.name from memberships m join companies c on c.id=m.company_id
     where m.user_id=$1 and m.role='owner'
       and (select count(*) from memberships o where o.company_id=m.company_id and o.role='owner') = 1
       and (select count(*) from memberships a where a.company_id=m.company_id) > 1`,
    [userId],
  );
  if (blocked.rows[0])
    throw new AppError("sole_owner", `Sie sind alleiniger Inhaber von „${blocked.rows[0].name}“. Bitte zuerst die Inhaberschaft übergeben.`);
  const alone = await db.query(
    `select m.company_id, b.stripe_customer_id as customer from memberships m left join billing b on b.company_id=m.company_id where m.user_id=$1
       and (select count(*) from memberships a where a.company_id=m.company_id) = 1 and m.role='owner'`,
    [userId],
  );
  for (const row of alone.rows) await db.query("delete from companies where id=$1", [row.company_id]);
  // Aus allen Firmen austreten: beendet laufende Uhren, gibt künftige Schichten frei (Trigger memberships_left)
  await db.query("delete from memberships where user_id=$1", [userId]);
  for (const t of ["passkeys", "push_subscriptions", "push_prefs", "stamp_sync", "stamp_sync_devices", "sessions"])
    await db.query(`delete from ${t} where user_id=$1`, [userId]);
  await db.query("delete from email_changes where user_id=$1", [userId]);
  await db.query("delete from password_resets where user_id=$1", [userId]);
  await db.query("delete from invitations where invited_by=$1 and accepted_at is null", [userId]);
  await db.query(
    "update users set name='Gelöschte Person', email=$2, password_hash=null, street='', zip='', city='', phone='', birthday=null, pii_enc=null where id=$1",
    [userId, `geloescht-${userId}@geloescht.invalid`],
  );
  for (const row of alone.rows) await endBilling(row.customer); // zuletzt: schlägt es fehl, bleibt alles bestehen
  return { companiesDeleted: alone.rows.length };
}

/** Alle Daten der Person (DSGVO Art. 15/20) als JSON-fähiges Objekt. */
export async function exportOwnData(db: Db, userId: string) {
  const q = async (sql: string) => (await db.query(sql, [userId])).rows;
  // Über listAbsences, damit Notiz und Attest entschlüsselt sind. Auch Firmen, aus denen die Person ausgeschieden ist.
  const abwesenheiten = [];
  for (const r of await q("select distinct company_id from absences where user_id=$1"))
    for (const a of await listAbsences(db, r.company_id, { userId, limit: 10_000 }))
      abwesenheiten.push({
        company_id: a.companyId, art: a.type, von: a.from, bis: a.to, status: a.status, notiz: a.note,
        attest: a.type === "krank" ? a.attest : undefined, entscheidung: a.decisionNote, erstellt: a.createdAt,
      });
  return {
    erstellt: new Date().toISOString(),
    konto: { ...(await q("select id, email, name, created_at from users where id=$1"))[0], ...(await loadPii(db, userId)) },
    firmen: await q(
      `select c.name, m.role as rolle, m.created_at as beigetreten from memberships m join companies c on c.id=m.company_id where m.user_id=$1`,
    ),
    zeiteintraege: await q(
      `select id, company_id, started_at, ended_at, break_seconds, note, source, deleted_at from work_entries where user_id=$1 order by started_at`,
    ),
    einstellungen: await q("select * from member_settings where user_id=$1"),
    monatsfreigaben: await q("select company_id, month, approved_at, revoked_at from month_approvals where user_id=$1 order by month"),
    schichten: await q("select company_id, starts_at, ends_at, break_minutes, title, note, published from shifts where user_id=$1 order by starts_at"),
    abwesenheiten,
    resturlaub_uebertrag: await q("select company_id, year, days from vacation_carryover where user_id=$1 order by year"),
    stundenkonto_buchungen: await q("select company_id, day::text as day, minutes, kind, note, created_at from balance_bookings where user_id=$1 order by day, created_at"),
    unterschriften: await q("select company_id, month, signer_role, signed_at, strokes from month_signatures where user_id=$1 order by signed_at"),
    aenderungsprotokoll: await q(
      "select company_id, entry_id, action, reason, before, after, created_at, actor_id = $1 as selbst from work_audit where user_id=$1 order by created_at",
    ),
    schichttausch: await q(
      `select company_id, shift_id, status, note, decision_note, created_at, updated_at, from_user = $1 as angeboten
       from shift_swaps where from_user=$1 or to_user=$1 order by created_at`,
    ),
    stempel_pin: await q("select company_id, set_at from member_pins where user_id=$1"),
    benachrichtigungen: {
      einstellungen: (await q("select plan, absence, reminder, staffing from push_prefs where user_id=$1"))[0] ?? null,
      geraete: await q("select device, endpoint, created_at from push_subscriptions where user_id=$1 order by created_at"),
    },
    passkeys: await q("select label, created_at from passkeys where user_id=$1"),
    geraete: await q("select device, created_at from sessions where user_id=$1 and expires_at > now()"),
  };
}
