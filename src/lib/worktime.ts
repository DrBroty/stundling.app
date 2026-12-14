import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import { AppError } from "./service";
import { assertUnlocked, getApproval, type Approval } from "./approval";
import { hashEntries, listSignatures, type Signature } from "./signature";
import { addDays, localDay, monthRange, zonedToUtc } from "./time";
import { overview, type MonthOverview, type Settings } from "./calc";

type Db = Pool | PoolClient;

export type Entry = {
  id: string;
  companyId: string;
  userId: string;
  startedAt: Date;
  endedAt: Date | null;
  breakSeconds: number;
  breakStartedAt: Date | null;
  note: string;
  source: "timer" | "manual";
  deletedAt: Date | null;
};

const COLS = "id, company_id, user_id, started_at, ended_at, break_seconds, break_started_at, note, source, deleted_at";

function mapEntry(r: Record<string, unknown>): Entry {
  return {
    id: r.id as string,
    companyId: r.company_id as string,
    userId: r.user_id as string,
    startedAt: r.started_at as Date,
    endedAt: (r.ended_at as Date) ?? null,
    breakSeconds: r.break_seconds as number,
    breakStartedAt: (r.break_started_at as Date) ?? null,
    note: r.note as string,
    source: r.source as Entry["source"],
    deletedAt: (r.deleted_at as Date) ?? null,
  };
}

const MAX_FUTURE_MS = 5 * 60_000;
const MAX_PAST_MS = 14 * 86400_000;
const MAX_ENTRY_MS = 24 * 3600_000;

// ---------- Stempeln (auch offline gesammelt und später gesendet) ----------

export const stampEventSchema = z.object({
  type: z.enum(["start", "pause", "resume", "stop"]),
  entryId: z.uuid(),
  at: z.iso.datetime(),
  companyId: z.uuid().optional(),
});
export type StampEvent = z.infer<typeof stampEventSchema>;
export type StampResult = { status: "ok" | "ignored"; reason?: string };

/**
 * Wendet ein Stempel-Ereignis an. Läuft idempotent: Dasselbe Ereignis zweimal zu senden
 * (z. B. nach Verbindungsabbruch) ändert nichts. Muss in `asUser` laufen.
 */
export async function applyStampEvent(c: PoolClient, userId: string, raw: unknown, now = new Date()): Promise<StampResult> {
  const p = stampEventSchema.safeParse(raw);
  if (!p.success) throw new AppError("invalid", "Ungültiges Stempel-Ereignis");
  const ev = p.data;
  const at = new Date(ev.at);
  if (at.getTime() > now.getTime() + MAX_FUTURE_MS) throw new AppError("invalid", "Zeitpunkt liegt in der Zukunft");
  if (at.getTime() < now.getTime() - MAX_PAST_MS) throw new AppError("invalid", "Zeitpunkt ist zu lange her. Bitte nachtragen.");
  const atIso = at.toISOString();

  if (ev.type === "start") {
    if (!ev.companyId) throw new AppError("invalid", "Firma fehlt");
    const exists = await c.query("select 1 from work_entries where id = $1", [ev.entryId]);
    if (exists.rowCount) return { status: "ok" }; // schon angelegt
    const running = await c.query("select 1 from work_entries where user_id = $1 and ended_at is null and deleted_at is null", [userId]);
    if (running.rowCount) return { status: "ignored", reason: "Es läuft schon ein anderer Eintrag" };
    await c.query("savepoint s");
    try {
      await c.query(
        `insert into work_entries(id, company_id, user_id, started_at, source, created_by)
         values ($1,$2,$3,$4,'timer',$3)`,
        [ev.entryId, ev.companyId, userId, atIso],
      );
    } catch (e) {
      await c.query("rollback to savepoint s");
      const code = (e as { code?: string }).code;
      if (code === "42501") throw new AppError("forbidden", "Keine Berechtigung für diese Firma");
      if (code === "23505") return { status: "ignored", reason: "Es läuft schon ein anderer Eintrag" };
      if (code === "23514") return { status: "ignored", reason: "Dieser Monat ist freigegeben" };
      throw e;
    }
    return { status: "ok" };
  }

  const own = "id = $1 and user_id = $2 and deleted_at is null";
  if (ev.type === "pause") {
    const r = await c.query(
      `update work_entries set break_started_at = $3::timestamptz, updated_at = now()
       where ${own} and ended_at is null and break_started_at is null and started_at <= $3::timestamptz`,
      [ev.entryId, userId, atIso],
    );
    return r.rowCount ? { status: "ok" } : { status: "ignored" };
  }
  if (ev.type === "resume") {
    const r = await c.query(
      `update work_entries
         set break_seconds = break_seconds + greatest(0, extract(epoch from ($3::timestamptz - break_started_at)))::int,
             break_started_at = null, updated_at = now()
       where ${own} and ended_at is null and break_started_at is not null`,
      [ev.entryId, userId, atIso],
    );
    return r.rowCount ? { status: "ok" } : { status: "ignored" };
  }
  // stop: Ende mindestens 1 s nach dem Start; offene Pause wird mit beendet
  const r = await c.query(
    `update work_entries
       set break_seconds = break_seconds + case when break_started_at is null then 0
             else greatest(0, extract(epoch from (greatest($3::timestamptz, started_at + interval '1 second') - break_started_at)))::int end,
           ended_at = greatest($3::timestamptz, started_at + interval '1 second'),
           break_started_at = null, updated_at = now()
     where ${own} and ended_at is null`,
    [ev.entryId, userId, atIso],
  );
  return r.rowCount ? { status: "ok" } : { status: "ignored" };
}

// ---------- Lesen ----------

export async function getRunning(c: Db, userId: string): Promise<Entry | null> {
  const r = await c.query(
    `select ${COLS} from work_entries where user_id = $1 and ended_at is null and deleted_at is null`,
    [userId],
  );
  return r.rows[0] ? mapEntry(r.rows[0]) : null;
}

export async function listEntries(c: Db, companyId: string, userId: string, from: Date, to: Date): Promise<Entry[]> {
  const r = await c.query(
    `select ${COLS} from work_entries
     where company_id = $1 and user_id = $2 and deleted_at is null and started_at >= $3 and started_at < $4
     order by started_at`,
    [companyId, userId, from, to],
  );
  return r.rows.map(mapEntry);
}

export async function getEntry(c: Db, id: string): Promise<Entry | null> {
  if (!z.uuid().safeParse(id).success) return null;
  const r = await c.query(`select ${COLS} from work_entries where id = $1`, [id]);
  return r.rows[0] ? mapEntry(r.rows[0]) : null;
}

export type AuditRow = {
  id: string; action: "nachtrag" | "korrektur" | "storno"; reason: string; actorName: string | null;
  before: Record<string, unknown> | null; after: Record<string, unknown> | null; createdAt: Date;
};

export async function listAudit(c: Db, entryId: string): Promise<AuditRow[]> {
  const r = await c.query(
    `select a.id, a.action, a.reason, a.before, a.after, a.created_at, u.name as actor_name
     from work_audit a left join users u on u.id = a.actor_id
     where a.entry_id = $1 order by a.created_at, a.id`,
    [entryId],
  );
  return r.rows.map((x) => ({
    id: x.id, action: x.action, reason: x.reason, actorName: x.actor_name, before: x.before, after: x.after, createdAt: x.created_at,
  }));
}

/** Soll-Einstellungen. Null, wenn die Person in dieser Firma nicht sichtbar oder kein Mitglied ist. */
export async function getSettings(c: Db, companyId: string, userId: string): Promise<Settings | null> {
  const r = await c.query(
    `select m.created_at, s.weekly_minutes, s.balance_start_minutes, s.start_date::text as start_date
     from memberships m
     left join member_settings s on s.company_id = m.company_id and s.user_id = m.user_id
     where m.company_id = $1 and m.user_id = $2`,
    [companyId, userId],
  );
  const row = r.rows[0];
  if (!row) return null;
  return {
    weeklyMinutes: row.weekly_minutes ?? 2400,
    balanceStartMinutes: row.balance_start_minutes ?? 0,
    startDay: row.start_date ?? localDay(row.created_at),
  };
}

/** Alle Einträge ab Startdatum (für Monat und Überstundenkonto). */
export async function listEntriesSince(c: Db, companyId: string, userId: string, startDay: string): Promise<Entry[]> {
  const from = zonedToUtc(startDay, "00:00") ?? new Date(0);
  const r = await c.query(
    `select ${COLS} from work_entries
     where company_id = $1 and user_id = $2 and deleted_at is null and started_at >= $3 order by started_at`,
    [companyId, userId, from],
  );
  return r.rows.map(mapEntry);
}

// ---------- Nachtragen, Korrigieren, Stornieren (mit Protokoll) ----------

const reasonSchema = z.string().trim().min(3, "Bitte eine Begründung angeben (mindestens 3 Zeichen)").max(500, "Begründung ist zu lang");
const noteSchema = z.string().trim().max(500, "Notiz ist zu lang");

export type ManualInput = {
  day: string; start: string; end: string; breakMinutes: number; note: string; reason: string;
};

function parseManual(i: ManualInput, now: Date) {
  const reason = reasonSchema.safeParse(i.reason);
  if (!reason.success) throw new AppError("invalid", reason.error.issues[0].message);
  const note = noteSchema.safeParse(i.note);
  if (!note.success) throw new AppError("invalid", note.error.issues[0].message);
  const start = zonedToUtc(i.day, i.start);
  let end = zonedToUtc(i.day, i.end);
  if (!start || !end) throw new AppError("invalid", "Datum oder Uhrzeit ungültig");
  // Ende vor Beginn = Nachtschicht über Mitternacht
  if (end <= start) end = new Date(end.getTime() + 86400_000);
  if (end.getTime() - start.getTime() > MAX_ENTRY_MS) throw new AppError("invalid", "Ein Eintrag darf höchstens 24 Stunden dauern");
  if (end.getTime() > now.getTime() + MAX_FUTURE_MS) throw new AppError("invalid", "Das Ende liegt in der Zukunft");
  if (!Number.isInteger(i.breakMinutes) || i.breakMinutes < 0) throw new AppError("invalid", "Pause ungültig");
  if (i.breakMinutes * 60_000 >= end.getTime() - start.getTime()) throw new AppError("invalid", "Die Pause ist länger als die Arbeitszeit");
  return { start, end, breakSeconds: i.breakMinutes * 60, note: note.data, reason: reason.data };
}

async function assertNoOverlap(c: Db, userId: string, start: Date, end: Date, exceptId?: string) {
  const r = await c.query(
    `select 1 from work_entries
     where user_id = $1 and deleted_at is null and ($4::uuid is null or id <> $4)
       and started_at < $3 and coalesce(ended_at, 'infinity'::timestamptz) > $2`,
    [userId, start, end, exceptId ?? null],
  );
  if (r.rowCount) throw new AppError("overlap", "In dieser Zeit gibt es schon einen anderen Eintrag");
}

const snapshot = (e: Entry) => ({
  startedAt: e.startedAt.toISOString(), endedAt: e.endedAt?.toISOString() ?? null,
  breakSeconds: e.breakSeconds, note: e.note,
});

async function audit(c: Db, e: { id: string; companyId: string; userId: string }, actorId: string, action: AuditRow["action"], reason: string, before: unknown, after: unknown) {
  await c.query(
    `insert into work_audit(entry_id, company_id, user_id, actor_id, action, reason, before, after)
     values ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [e.id, e.companyId, e.userId, actorId, action, reason, before ? JSON.stringify(before) : null, after ? JSON.stringify(after) : null],
  );
}

/** Nachtragen für sich selbst (Mitarbeiter) oder für eine Person der Firma (Leitung). Muss in `asUser` laufen. */
export async function createManualEntry(
  c: PoolClient, actorId: string, companyId: string, targetUserId: string, input: ManualInput, now = new Date(),
): Promise<string> {
  const p = parseManual(input, now);
  if (targetUserId !== actorId) {
    const role = await c.query("select app_role_in($1) as r", [companyId]);
    if (role.rows[0].r !== "owner" && role.rows[0].r !== "manager") throw new AppError("forbidden", "Keine Berechtigung");
  }
  const member = await c.query("select app_is_member($1,$2) as m", [companyId, targetUserId]);
  if (!member.rows[0].m) throw new AppError("forbidden", "Keine Berechtigung");
  await assertUnlocked(c, companyId, targetUserId, [p.start]);
  await assertNoOverlap(c, targetUserId, p.start, p.end);
  const id = crypto.randomUUID();
  try {
    await c.query(
      `insert into work_entries(id, company_id, user_id, started_at, ended_at, break_seconds, note, source, created_by)
       values ($1,$2,$3,$4,$5,$6,$7,'manual',$8)`,
      [id, companyId, targetUserId, p.start, p.end, p.breakSeconds, p.note, actorId],
    );
  } catch (e) {
    if ((e as { code?: string }).code === "42501") throw new AppError("forbidden", "Keine Berechtigung");
    throw e;
  }
  const e = (await getEntry(c, id))!;
  await audit(c, e, actorId, "nachtrag", p.reason, null, snapshot(e));
  return id;
}

async function loadEditable(c: Db, id: string): Promise<Entry> {
  const e = await getEntry(c, id);
  if (!e) throw new AppError("notfound", "Eintrag nicht gefunden");
  if (e.deletedAt) throw new AppError("invalid", "Dieser Eintrag ist storniert");
  if (!e.endedAt) throw new AppError("invalid", "Der Eintrag läuft noch. Bitte zuerst das Stempeln beenden.");
  return e;
}

export async function correctEntry(c: PoolClient, actorId: string, entryId: string, input: ManualInput, now = new Date()) {
  const before = await loadEditable(c, entryId);
  const p = parseManual(input, now);
  await assertUnlocked(c, before.companyId, before.userId, [before.startedAt, p.start]);
  await assertNoOverlap(c, before.userId, p.start, p.end, entryId);
  const r = await c.query(
    `update work_entries set started_at=$2, ended_at=$3, break_seconds=$4, note=$5, updated_at=now()
     where id=$1 and deleted_at is null and ended_at is not null`,
    [entryId, p.start, p.end, p.breakSeconds, p.note],
  );
  if (!r.rowCount) throw new AppError("forbidden", "Keine Berechtigung");
  const after = (await getEntry(c, entryId))!;
  await audit(c, after, actorId, "korrektur", p.reason, snapshot(before), snapshot(after));
}

export async function cancelEntry(c: PoolClient, actorId: string, entryId: string, reasonRaw: string) {
  const reason = reasonSchema.safeParse(reasonRaw);
  if (!reason.success) throw new AppError("invalid", reason.error.issues[0].message);
  const before = await loadEditable(c, entryId);
  await assertUnlocked(c, before.companyId, before.userId, [before.startedAt]);
  const r = await c.query(
    "update work_entries set deleted_at = now(), updated_at = now() where id = $1 and deleted_at is null",
    [entryId],
  );
  if (!r.rowCount) throw new AppError("forbidden", "Keine Berechtigung");
  await audit(c, before, actorId, "storno", reason.data, snapshot(before), null);
}

// ---------- Soll-Einstellungen (nur Inhaber/Leitung) ----------

export async function saveSettings(
  c: PoolClient, actorId: string, companyId: string, userId: string,
  input: { weeklyHours: number; balanceStartHours: number; startDay: string },
) {
  const weekly = Math.round(input.weeklyHours * 60);
  const bal = Math.round(input.balanceStartHours * 60);
  if (!(weekly >= 0 && weekly <= 4200)) throw new AppError("invalid", "Wochenstunden: 0 bis 70");
  if (!(Math.abs(bal) <= 600000)) throw new AppError("invalid", "Startsaldo ist zu groß");
  if (!zonedToUtc(input.startDay, "00:00")) throw new AppError("invalid", "Startdatum ungültig");
  const role = await c.query("select app_role_in($1) as r", [companyId]);
  if (role.rows[0].r !== "owner" && role.rows[0].r !== "manager") throw new AppError("forbidden", "Keine Berechtigung");
  void actorId;
  try {
    const r = await c.query(
      `insert into member_settings(company_id, user_id, weekly_minutes, balance_start_minutes, start_date)
       values ($1,$2,$3,$4,$5)
       on conflict (company_id, user_id) do update
         set weekly_minutes = excluded.weekly_minutes, balance_start_minutes = excluded.balance_start_minutes,
             start_date = excluded.start_date, updated_at = now()`,
      [companyId, userId, weekly, bal, input.startDay],
    );
    if (!r.rowCount) throw new AppError("forbidden", "Keine Berechtigung");
  } catch (e) {
    if ((e as { code?: string }).code === "42501") throw new AppError("forbidden", "Keine Berechtigung");
    throw e;
  }
}

// ---------- Monatsdaten (Seite, CSV, PDF) ----------

export type MonthData = {
  month: string;
  settings: Settings;
  overview: MonthOverview;
  entries: Entry[];
  approval: Approval | null;
  signatures: Signature[];
};

/** Alles, was Monatsübersicht, CSV und PDF für eine Person brauchen. Null, wenn die Person nicht sichtbar ist. */
export async function loadMonth(c: Db, companyId: string, userId: string, month: string, now = new Date()): Promise<MonthData | null> {
  const range = monthRange(month);
  if (!range) return null;
  const settings = await getSettings(c, companyId, userId);
  if (!settings) return null;
  const since = await listEntriesSince(c, companyId, userId, settings.startDay < range.first ? settings.startDay : range.first);
  const entries = await listEntries(c, companyId, userId, zonedToUtc(range.first, "00:00")!, zonedToUtc(addDays(range.last, 1), "00:00")!);
  const approval = await getApproval(c, companyId, userId, month);
  const signatures = await listSignatures(c, companyId, userId, month, hashEntries(entries));
  return { month, settings, overview: overview({ month: range, entries: since, settings, now }), entries, approval, signatures };
}
