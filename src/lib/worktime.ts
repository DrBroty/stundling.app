import { loadPii } from "./pii";
import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import { AppError } from "./service";
import { assertOpen } from "./billing";
import { freeDays, holidayBook } from "./absence";
import { checkRules, surchargeMinutes, type Finding, type Seg, type Surcharge } from "./arbzg";
import { holidaysBetween } from "./holidays";
import { assertStartUnchanged, assertUnlocked, frozenMonths, getApproval, type Approval, type MonthBasis } from "./approval";
import { hashDays, hashEntries, listSignatures, type Signature } from "./signature";
import { addDays, fmtDay, fmtTime, localDay, monthRange, weekday, zonedSpan, zonedToUtc } from "./time";
import { overview, type FrozenDay, type MonthOverview, type Settings } from "./calc";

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
  /** Zeit kam von einem Gerät ohne Server-Kontakt */
  offline: boolean;
  /** "unsicher": Gerätezeit wich ab oder die Uhr lief rückwärts */
  timeFlag: "unsicher" | null;
};

const COLS = "id, company_id, user_id, started_at, ended_at, break_seconds, break_started_at, note, source, deleted_at, offline, time_flag";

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
    offline: (r.offline as boolean) ?? false,
    timeFlag: (r.time_flag as Entry["timeFlag"]) ?? null,
  };
}

/** Abweichung, ab der eine Gerätezeit als unsicher gilt */
export const CLOCK_TOLERANCE_MS = 2 * 60_000;
/** So lange darf ein Gerät offline stempeln. Älteres nur als Nachtrag mit Begründung. */
export const OFFLINE_MAX_MS = 48 * 3600_000;
const MAX_FUTURE_MS = 5 * 60_000; // Nachtrag: Ende höchstens 5 Min. in der Zukunft
const MAX_ENTRY_MS = 24 * 3600_000;

// ---------- Stempeln (auch offline gesammelt und später gesendet) ----------

export const stampEventSchema = z.object({
  type: z.enum(["start", "pause", "resume", "stop"]),
  entryId: z.uuid(),
  at: z.iso.datetime(),
  companyId: z.uuid().optional(),
  /** true: Ereignis wurde ohne Server-Kontakt erfasst. Nur ein ausdrückliches false gilt als live. */
  offline: z.boolean().optional(),
  deviceId: z.string().max(64).optional(),
  /** Gerät hat bemerkt, dass seine Uhr rückwärts lief */
  clockBack: z.boolean().optional(),
});
export type StampEvent = z.infer<typeof stampEventSchema>;
export type StampResult = { status: "ok" | "ignored"; reason?: string };

export type StampTime = { at: Date; offline: boolean; flag: boolean };

/**
 * Welche Zeit gilt für ein Stempel-Ereignis?
 * - Live (offline === false): immer die Serverzeit. Die Gerätezeit dient nur zum Vergleich.
 * - Offline: Gerätezeit, aber nie in der Zukunft, nie älter als 48 h und nie vor dem letzten Serverkontakt.
 */
export function resolveStampTime(ev: StampEvent, now: Date, lastSyncAt: Date | null): StampTime {
  const claimed = new Date(ev.at);
  if (ev.offline === false) {
    return { at: now, offline: false, flag: Math.abs(now.getTime() - claimed.getTime()) > CLOCK_TOLERANCE_MS || !!ev.clockBack };
  }
  if (claimed.getTime() > now.getTime() + CLOCK_TOLERANCE_MS) throw new AppError("invalid", "Zeitpunkt liegt in der Zukunft");
  if (lastSyncAt && claimed.getTime() < lastSyncAt.getTime() - 60_000)
    throw new AppError("invalid", "Zeitpunkt liegt vor dem letzten Serverkontakt. Bitte nachtragen.");
  if (claimed.getTime() < now.getTime() - OFFLINE_MAX_MS) throw new AppError("invalid", "Zeitpunkt ist zu lange her (über 48 Stunden). Bitte nachtragen.");
  return { at: claimed.getTime() > now.getTime() ? now : claimed, offline: true, flag: !!ev.clockBack };
}

/**
 * Letzter Serverkontakt dieses Geräts. Ist das Gerät noch unbekannt, gilt der letzte Kontakt der Person (strenger).
 * Je Gerät, weil sonst ein offline gestempeltes Handy leer ausgeht, sobald die Person am PC online war.
 */
export async function getLastSync(c: Db, userId: string, deviceId?: string | null): Promise<Date | null> {
  if (deviceId) {
    const d = await c.query("select last_sync_at from stamp_sync_devices where user_id = $1 and device_id = $2", [userId, deviceId]);
    if (d.rows[0]) return d.rows[0].last_sync_at;
  }
  const r = await c.query("select last_sync_at from stamp_sync where user_id = $1", [userId]);
  return r.rows[0]?.last_sync_at ?? null;
}

export async function touchSync(c: Db, userId: string, now = new Date(), deviceId?: string | null) {
  if (deviceId)
    await c.query(
      `insert into stamp_sync_devices(user_id, device_id, last_sync_at) values ($1, $2, $3)
       on conflict (user_id, device_id) do update set last_sync_at = greatest(stamp_sync_devices.last_sync_at, excluded.last_sync_at)`,
      [userId, deviceId, now],
    );
  await c.query(
    `insert into stamp_sync(user_id, last_sync_at) values ($1, $2)
     on conflict (user_id) do update set last_sync_at = greatest(stamp_sync.last_sync_at, excluded.last_sync_at)`,
    [userId, now],
  );
}

/**
 * Wendet ein Stempel-Ereignis an. Läuft idempotent: Dasselbe Ereignis zweimal zu senden
 * (z. B. nach Verbindungsabbruch) ändert nichts. Muss in `asUser` laufen.
 * `lastSyncAt` ist der letzte Serverkontakt vor dem Senden (einmal je Stapel lesen).
 */
export async function applyStampEvent(
  c: PoolClient, userId: string, raw: unknown, now = new Date(), lastSyncAt: Date | null = null,
): Promise<StampResult> {
  const p = stampEventSchema.safeParse(raw);
  if (!p.success) throw new AppError("invalid", "Ungültiges Stempel-Ereignis");
  const ev = p.data;
  const t = resolveStampTime(ev, now, lastSyncAt);
  const atIso = t.at.toISOString();
  const mark = async () => {
    if (t.offline || t.flag)
      await c.query(
        "update work_entries set offline = offline or $2, time_flag = case when $3 then 'unsicher' else time_flag end where id = $1 and user_id = $4",
        [ev.entryId, t.offline, t.flag, userId],
      );
  };

  if (ev.type === "start") {
    if (!ev.companyId) throw new AppError("invalid", "Firma fehlt");
    const exists = await c.query("select 1 from work_entries where id = $1", [ev.entryId]);
    if (exists.rowCount) return { status: "ok" }; // schon angelegt
    const running = await c.query("select 1 from work_entries where user_id = $1 and ended_at is null and deleted_at is null", [userId]);
    if (running.rowCount) return { status: "ignored", reason: "Es läuft schon ein anderer Eintrag" };
    await assertOpen(c, ev.companyId, t.at); // Abo pausiert: kein neuer Eintrag. Beenden geht immer.
    await c.query("savepoint s");
    try {
      await c.query(
        `insert into work_entries(id, company_id, user_id, started_at, source, created_by, device_id, offline, time_flag)
         values ($1,$2,$3,$4,'timer',$3,$5,$6,$7)`,
        [ev.entryId, ev.companyId, userId, atIso, ev.deviceId ?? null, t.offline, t.flag ? "unsicher" : null],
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
    if (r.rowCount) await mark();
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
    if (r.rowCount) await mark();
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
  if (r.rowCount) await mark();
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

/** Laufender Eintrag in der Form, die die Stempeluhr im Browser nutzt. */
export type RunState = { id: string; companyId: string; startedAt: string; breakStartedAt: string | null; breakSeconds: number };
export const runState = (e: Entry | null): RunState | null => e && {
  id: e.id, companyId: e.companyId, startedAt: e.startedAt.toISOString(),
  breakStartedAt: e.breakStartedAt?.toISOString() ?? null, breakSeconds: e.breakSeconds,
};

export async function listEntries(c: Db, companyId: string, userId: string, from: Date, to: Date): Promise<Entry[]> {
  const r = await c.query(
    `select ${COLS} from work_entries
     where company_id = $1 and user_id = $2 and deleted_at is null and started_at >= $3 and started_at < $4
     order by started_at`,
    [companyId, userId, from, to],
  );
  return r.rows.map(mapEntry);
}

/** Alle Einträge der Firma, die in den Zeitraum hineinreichen: auch laufende von gestern. */
export async function listEntriesDuring(c: Db, companyId: string, from: Date, to: Date): Promise<Entry[]> {
  const r = await c.query(
    `select ${COLS} from work_entries
     where company_id = $1 and deleted_at is null and started_at < $3 and (ended_at is null or ended_at > $2)
     order by started_at`,
    [companyId, from, to],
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

/** Soll-Einstellungen. Null, wenn die Person in dieser Firma nicht sichtbar ist. Die Leitung sieht auch Ausgeschiedene (`endDay`). */
export async function getSettings(c: Db, companyId: string, userId: string): Promise<Settings | null> {
  const r = await c.query(
    `select m.created_at, m.left_at, s.weekly_minutes, s.balance_start_minutes, s.start_date::text as start_date, s.prep_minutes
     from (select created_at, null::timestamptz as left_at from memberships where company_id = $1 and user_id = $2
           union all select joined_at, left_at from former_members where company_id = $1 and user_id = $2) m
     left join member_settings s on s.company_id = $1 and s.user_id = $2`,
    [companyId, userId],
  );
  const row = r.rows[0];
  if (!row) return null;
  const adj = await c.query("select day::text as day, minutes from balance_bookings where company_id=$1 and user_id=$2", [companyId, userId]);
  return {
    adjustments: adj.rows.map((x) => ({ day: x.day as string, minutes: x.minutes as number })),
    weeklyMinutes: row.weekly_minutes ?? 2400,
    prepMinutes: row.prep_minutes ?? 0,
    balanceStartMinutes: row.balance_start_minutes ?? 0,
    startDay: row.start_date ?? localDay(row.created_at),
    ...(row.left_at ? { endDay: localDay(row.left_at) } : {}),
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
  const span = zonedSpan(i.day, i.start, i.end); // Ende vor Beginn = Nachtschicht über Mitternacht
  if (!span) throw new AppError("invalid", "Datum oder Uhrzeit ungültig");
  const { s: start, e: end } = span;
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
  return e;
}

/** Laufende Einträge beendet die Person selbst. Nur Inhaber und Leitung dürfen eine vergessene Uhr für andere beenden. */
async function assertMayEnd(c: Db, actorId: string, e: Entry) {
  if (e.endedAt) return;
  const role = (await c.query("select app_role_in($1) as r", [e.companyId])).rows[0].r;
  if (e.userId === actorId || (role !== "owner" && role !== "manager"))
    throw new AppError("invalid", "Der Eintrag läuft noch. Bitte zuerst das Stempeln beenden.");
}

export async function correctEntry(c: PoolClient, actorId: string, entryId: string, input: ManualInput, now = new Date()) {
  const before = await loadEditable(c, entryId);
  await assertMayEnd(c, actorId, before);
  const p = parseManual(input, now);
  await assertUnlocked(c, before.companyId, before.userId, [before.startedAt, p.start]);
  await assertNoOverlap(c, before.userId, p.start, p.end, entryId);
  const r = await c.query(
    `update work_entries set started_at=$2, ended_at=$3, break_seconds=$4, break_started_at=null, note=$5, updated_at=now()
     where id=$1 and deleted_at is null`,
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
  if (!before.endedAt) throw new AppError("invalid", "Der Eintrag läuft noch. Bitte zuerst das Stempeln beenden.");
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
  await assertStartUnchanged(c, companyId, userId, await getSettings(c, companyId, userId), input.startDay, bal);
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
  /** Wochenstunden, die für diesen Monat gelten (bei freigegebenen Monaten der festgehaltene Stand) */
  weeklyMinutes: number;
  overview: MonthOverview;
  entries: Entry[];
  approval: Approval | null;
  signatures: Signature[];
  /** Hinweise zum Arbeitszeitgesetz (ArbZG/JArbSchG) für diesen Monat */
  findings: Finding[];
  /** Stunden mit Zuschlags-Anspruch: Nacht, Sonntag, Feiertag */
  surcharge: Surcharge;
};

/** Arbeitszeitgesetz-Hinweise und Zuschlagsstunden eines Monats. */
export async function monthChecks(c: Db, companyId: string, userId: string, range: { first: string; last: string }, frozen?: Map<string, MonthBasis>): Promise<{ findings: Finding[]; surcharge: Surcharge }> {
  // Zwei Tage davor (Ruhezeit am Monatsersten) und die angebrochenen Wochen ganz mitlesen (Wochenarbeitszeit), nur beendete Einträge
  const monday = addDays(range.first, -((weekday(range.first) + 6) % 7)), before = addDays(range.first, -2);
  const winFrom = monday < before ? monday : before, winTo = addDays(range.last, (7 - weekday(range.last)) % 7);
  const window = await listEntries(c, companyId, userId, zonedToUtc(winFrom, "00:00")!, zonedToUtc(addDays(winTo, 1), "00:00")!);
  const segs: Seg[] = window.filter((e) => e.endedAt).map((e) => ({ start: e.startedAt, end: e.endedAt!, breakSeconds: e.breakSeconds }));
  const hr = (await holidayBook(c, companyId)).of(userId);
  const hol = holidaysBetween(winFrom, winTo, hr.state, hr.extras);
  for (const [m, b] of frozen ?? (await frozenMonths(c, companyId, userId))) {
    for (const d of [...hol.keys()]) if (d.startsWith(m)) hol.delete(d);
    for (const [d, n] of b.holidays) hol.set(d, n);
  }
  const findings = checkRules({ segs, holidays: hol, birthday: (await loadPii(c, userId))?.birthday ?? null, from: range.first, to: range.last });
  const surcharge = surchargeMinutes(segs.filter((x) => localDay(x.start) >= range.first && localDay(x.start) <= range.last), hol);
  return { findings, surcharge };
}

/** Alles, was Monatsübersicht, CSV und PDF für eine Person brauchen. Null, wenn die Person nicht sichtbar ist. */
export async function loadMonth(c: Db, companyId: string, userId: string, month: string, now = new Date()): Promise<MonthData | null> {
  const range = monthRange(month);
  if (!range) return null;
  const settings = await getSettings(c, companyId, userId);
  if (!settings) return null;
  const since = await listEntriesSince(c, companyId, userId, settings.startDay < range.first ? settings.startDay : range.first);
  const entries = await listEntries(c, companyId, userId, zonedToUtc(range.first, "00:00")!, zonedToUtc(addDays(range.last, 1), "00:00")!);
  const free = await freeDays(c, companyId, userId, settings.startDay < range.first ? settings.startDay : range.first, range.last);
  const approval = await getApproval(c, companyId, userId, month);
  const frozen = await frozenMonths(c, companyId, userId);
  const o = overview({ month: range, entries: since, settings, now, freeDays: free, frozen: frozenDays(frozen) });
  const signatures = await listSignatures(c, companyId, userId, month, hashEntries(entries), hashDays(o.days));
  const { findings, surcharge } = await monthChecks(c, companyId, userId, range, frozen);
  return { month, settings, weeklyMinutes: frozen.get(month)?.weekly ?? settings.weeklyMinutes, overview: o, entries, approval, signatures, findings, surcharge };
}

const frozenDays = (m: Map<string, MonthBasis>) => new Map<string, FrozenDay>([...m.values()].flatMap((b) => b.days.map((d) => [d.day, d] as const)));

/** Stand eines vergangenen Monats nach heutigen Einstellungen (wird bei der Freigabe festgehalten). Null, wenn die Person nicht sichtbar ist. */
export async function monthBasis(c: Db, companyId: string, userId: string, month: string): Promise<MonthBasis | null> {
  const range = monthRange(month);
  const settings = range && await getSettings(c, companyId, userId);
  if (!range || !settings) return null;
  const free = await freeDays(c, companyId, userId, range.first, range.last);
  const { days } = overview({ month: range, entries: [], settings, now: zonedToUtc(addDays(range.last, 1), "12:00")!, freeDays: free });
  const hr = (await holidayBook(c, companyId)).of(userId);
  return {
    weekly: settings.weeklyMinutes,
    days: days.map((d) => ({ day: d.day, soll: d.sollMin, prep: d.prepMin ?? 0, ...(d.label ? { label: d.label } : {}) })),
    holidays: [...holidaysBetween(range.first, range.last, hr.state, hr.extras)].filter(([d]) => d.startsWith(month)),
  };
}

export type AuditLogRow = AuditRow & { entryId: string; userId: string; userName: string };

/** Änderungsprotokoll einer Firma für einen Monat (nach Zeitpunkt der Änderung). Nur für Leitung/Inhaber sinnvoll (RLS). */
export async function listCompanyAudit(c: Db, companyId: string, month: string): Promise<AuditLogRow[]> {
  const range = monthRange(month);
  if (!range) return [];
  const r = await c.query(
    `select a.id, a.entry_id, a.user_id, a.action, a.reason, a.before, a.after, a.created_at, coalesce(ua.name, fa.name) as actor_name, coalesce(uu.name, fu.name) as user_name
     from work_audit a left join users ua on ua.id = a.actor_id left join users uu on uu.id = a.user_id
     left join former_people($1) fa on fa.user_id = a.actor_id left join former_people($1) fu on fu.user_id = a.user_id
     where a.company_id = $1 and a.created_at >= $2 and a.created_at < $3 order by a.seq desc`,
    [companyId, zonedToUtc(range.first, "00:00"), zonedToUtc(addDays(range.last, 1), "00:00")],
  );
  return r.rows.map((x) => ({
    id: x.id, entryId: x.entry_id, userId: x.user_id, action: x.action, reason: x.reason, actorName: x.actor_name, userName: x.user_name ?? "–",
    before: x.before, after: x.after, createdAt: x.created_at,
  }));
}

/** Prüft die Hash-Kette des Protokolls. `broken` > 0 heißt: ein Eintrag wurde verändert oder entfernt. */
export async function verifyAudit(c: Db, companyId: string): Promise<{ total: number; broken: number }> {
  const r = await c.query("select total, broken from work_audit_verify($1)", [companyId]);
  return { total: Number(r.rows[0].total), broken: Number(r.rows[0].broken) };
}

/** Lesbare Kurzform eines Eintrags aus dem Protokoll. */
export function snapText(s: Record<string, unknown> | null): string {
  if (!s) return "–";
  const a = new Date(String(s.startedAt));
  const b = s.endedAt ? new Date(String(s.endedAt)) : null;
  return `${fmtDay(localDay(a))} ${fmtTime(a)}–${b ? fmtTime(b) : "?"}, Pause ${Math.round(Number(s.breakSeconds) / 60)} min${s.note ? `, „${s.note}“` : ""}`;
}
