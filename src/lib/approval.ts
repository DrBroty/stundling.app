import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import { AppError } from "./service";
import type { FrozenDay } from "./calc";
import { monthBasis } from "./worktime";
import { localDay, monthRange, zonedToUtc, addDays } from "./time";

type Db = Pool | PoolClient;

export type Approval = { id: string; approvedAt: Date; approvedByName: string | null };

const monthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Monat ungültig");
const reasonSchema = z.string().trim().min(3, "Bitte eine Begründung angeben (mindestens 3 Zeichen)").max(500, "Begründung ist zu lang");
const fmtMonth = (m: string) => `${m.slice(5)}.${m.slice(0, 4)}`;

export async function getApproval(c: Db, companyId: string, userId: string, month: string): Promise<Approval | null> {
  const r = await c.query(
    `select a.id, a.approved_at, u.name from month_approvals a left join users u on u.id = a.approved_by
     where a.company_id = $1 and a.user_id = $2 and a.month = $3 and a.revoked_at is null`,
    [companyId, userId, month],
  );
  const x = r.rows[0];
  return x ? { id: x.id, approvedAt: x.approved_at, approvedByName: x.name } : null;
}

/** Alle gültigen Freigaben einer Firma für einen Monat, nach Person. */
export async function approvalsForMonth(c: Db, companyId: string, month: string): Promise<Map<string, Approval>> {
  const r = await c.query(
    `select a.id, a.user_id, a.approved_at, u.name from month_approvals a left join users u on u.id = a.approved_by
     where a.company_id = $1 and a.month = $2 and a.revoked_at is null`,
    [companyId, month],
  );
  return new Map(r.rows.map((x) => [x.user_id as string, { id: x.id, approvedAt: x.approved_at, approvedByName: x.name }]));
}

/** Wirft, wenn einer der Zeitpunkte in einem freigegebenen Monat liegt. */
export async function assertUnlocked(c: Db, companyId: string, userId: string, times: Date[]) {
  const months = [...new Set(times.map((t) => localDay(t).slice(0, 7)))];
  await assertMonthsUnlocked(c, companyId, userId, months);
}

/** Wie assertUnlocked, für einen Zeitraum in Tagen (Abwesenheit, Buchung). */
export async function assertDaysUnlocked(c: Db, companyId: string, userId: string, from: string, to: string) {
  const r = await c.query(
    "select month from month_approvals where company_id = $1 and user_id = $2 and month between $3 and $4 and revoked_at is null order by month limit 1",
    [companyId, userId, from.slice(0, 7), to.slice(0, 7)],
  );
  if (r.rowCount) await assertMonthsUnlocked(c, companyId, userId, [r.rows[0].month]);
}

/** Was eine Freigabe festhält (Spalte `basis`). */
export type MonthBasis = { weekly: number; days: FrozenDay[]; holidays: [string, string][] };

/** Festgehaltene Stände aller gültigen Freigaben einer Person: Monat → Stand. */
export async function frozenMonths(c: Db, companyId: string, userId: string): Promise<Map<string, MonthBasis>> {
  const r = await c.query(
    "select month, basis from month_approvals where company_id = $1 and user_id = $2 and revoked_at is null and basis is not null",
    [companyId, userId],
  );
  return new Map(r.rows.map((x) => [x.month as string, x.basis as MonthBasis]));
}

/** Startsaldo und „Zählt ab“ verschieben das Konto rückwirkend. Nach der ersten Freigabe geht das nur noch über eine Buchung. */
export async function assertStartUnchanged(c: Db, companyId: string, userId: string, old: { startDay: string; balanceStartMinutes: number } | null, startDay: string, balanceStartMinutes: number) {
  if (!old || (old.startDay === startDay && old.balanceStartMinutes === balanceStartMinutes)) return;
  const r = await c.query("select 1 from month_approvals where company_id = $1 and user_id = $2 and revoked_at is null limit 1", [companyId, userId]);
  if (r.rowCount) throw new AppError("locked", "Es gibt schon freigegebene Monate. Startsaldo und „Zählt ab“ lassen sich nicht mehr ändern. Bitte das Stundenkonto mit einer Buchung korrigieren.");
}

/** Nach dem Update: Freigaben aus älteren Versionen bekommen ihren Stand nachgetragen (Eigentümer-Rolle, siehe scripts/migrate.ts). */
export async function fillBasis(db: Pool): Promise<number> {
  const r = await db.query("select id, company_id, user_id, month from month_approvals where revoked_at is null and basis is null");
  let n = 0;
  for (const x of r.rows) {
    const b = await monthBasis(db, x.company_id, x.user_id, x.month);
    if (b) n += (await db.query("update month_approvals set basis = $2 where id = $1 and basis is null", [x.id, JSON.stringify(b)])).rowCount ?? 0;
  }
  return n;
}

async function assertMonthsUnlocked(c: Db, companyId: string, userId: string, months: string[]) {
  const r = await c.query(
    "select month from month_approvals where company_id = $1 and user_id = $2 and month = any($3) and revoked_at is null",
    [companyId, userId, months],
  );
  if (r.rowCount) {
    throw new AppError("locked", `Der Monat ${fmtMonth(r.rows[0].month)} ist freigegeben. Die Leitung muss die Freigabe erst aufheben.`);
  }
}

async function requireLead(c: Db, companyId: string) {
  const role = await c.query("select app_role_in($1) as r", [companyId]);
  if (role.rows[0].r !== "owner" && role.rows[0].r !== "manager") throw new AppError("forbidden", "Keine Berechtigung");
}

/** Monat freigeben. Nur vergangene Monate, ohne laufenden Eintrag. Muss in `asUser` laufen. */
export async function approveMonth(
  c: PoolClient, actorId: string, companyId: string, userId: string, monthRaw: string, now = new Date(),
) {
  const m = monthSchema.safeParse(monthRaw);
  if (!m.success) throw new AppError("invalid", m.error.issues[0].message);
  const month = m.data;
  await requireLead(c, companyId);
  const member = await c.query("select app_was_member($1,$2) as m", [companyId, userId]);
  if (!member.rows[0].m) throw new AppError("forbidden", "Keine Berechtigung");
  if (userId === actorId) {
    const role = await c.query("select app_role_in($1) as r", [companyId]);
    if (role.rows[0].r !== "owner") throw new AppError("forbidden", "Die eigene Zeit gibt nur der Inhaber frei. Bitte eine andere Leitungsperson fragen.");
  }
  const range = monthRange(month)!;
  if (range.last >= localDay(now)) throw new AppError("invalid", "Ein Monat lässt sich erst nach seinem Ende freigeben");
  const end = zonedToUtc(addDays(range.last, 1), "00:00")!;
  const running = await c.query(
    "select 1 from work_entries where company_id = $1 and user_id = $2 and ended_at is null and deleted_at is null and started_at < $3",
    [companyId, userId, end],
  );
  if (running.rowCount) throw new AppError("invalid", "Es läuft noch ein Eintrag. Bitte zuerst das Stempeln beenden.");
  await c.query("savepoint s");
  try {
    await c.query("insert into month_approvals(company_id, user_id, month, approved_by, basis) values ($1,$2,$3,$4,$5)",
      [companyId, userId, month, actorId, JSON.stringify(await monthBasis(c, companyId, userId, month))]);
  } catch (e) {
    await c.query("rollback to savepoint s");
    const code = (e as { code?: string }).code;
    if (code === "23505") throw new AppError("invalid", "Der Monat ist schon freigegeben");
    if (code === "42501") throw new AppError("forbidden", "Keine Berechtigung");
    throw e;
  }
}

export async function revokeApproval(
  c: PoolClient, actorId: string, companyId: string, userId: string, monthRaw: string, reasonRaw: string,
) {
  const m = monthSchema.safeParse(monthRaw);
  if (!m.success) throw new AppError("invalid", m.error.issues[0].message);
  const reason = reasonSchema.safeParse(reasonRaw);
  if (!reason.success) throw new AppError("invalid", reason.error.issues[0].message);
  await requireLead(c, companyId);
  let r;
  try {
    r = await c.query(
      `update month_approvals set revoked_at = now(), revoked_by = $4, revoke_reason = $5
       where company_id = $1 and user_id = $2 and month = $3 and revoked_at is null`,
      [companyId, userId, m.data, actorId, reason.data],
    );
  } catch (e) {
    if ((e as { code?: string }).code === "42501") throw new AppError("forbidden", "Keine Berechtigung");
    throw e;
  }
  if (!r.rowCount) throw new AppError("invalid", "Für diesen Monat gibt es keine Freigabe");
}
