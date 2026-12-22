import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import { AppError } from "./service";
import { addDays, daysBetween, fmtTime, localDay, weekday, zonedSpan, zonedToUtc } from "./time";

type Db = Pool | PoolClient;

export type Shift = {
  id: string; companyId: string; locationId: string | null; userId: string | null;
  startsAt: Date; endsAt: Date; breakMinutes: number; title: string; note: string; published: boolean; seriesId: string | null;
};
export type Location = { id: string; name: string };
export type Template = { id: string; name: string; start: string; end: string; breakMinutes: number; locationId: string | null };
export type Person = { userId: string; name: string };

const COLS = "id, company_id, location_id, user_id, starts_at, ends_at, break_minutes, title, note, published, series_id";
const mapShift = (r: Record<string, unknown>): Shift => ({
  id: r.id as string, companyId: r.company_id as string, locationId: (r.location_id as string) ?? null, userId: (r.user_id as string) ?? null,
  startsAt: r.starts_at as Date, endsAt: r.ends_at as Date, breakMinutes: r.break_minutes as number, title: r.title as string,
  note: r.note as string, published: r.published as boolean, seriesId: (r.series_id as string) ?? null,
});

const MAX_SERIES = 200;
const dayRe = /^\d{4}-\d{2}-\d{2}$/;
const uuidOrNull = z.union([z.uuid(), z.literal(""), z.null()]).transform((v) => (v ? v : null));

export async function requireLead(c: Db, companyId: string) {
  const r = await c.query("select app_role_in($1) as r", [companyId]);
  if (r.rows[0].r !== "owner" && r.rows[0].r !== "manager") throw new AppError("forbidden", "Nur Inhaber und Leitung dürfen den Dienstplan ändern");
}

/** Übersetzt Datenbankfehler in verständliche Meldungen. */
function dbError(e: unknown, when?: string): never {
  const code = (e as { code?: string }).code;
  const msg = (e as { message?: string }).message ?? "";
  if (code === "23P01") throw new AppError("overlap", `Die Person hat zu dieser Zeit schon eine Schicht${when ? ` (${when})` : ""}`);
  if (code === "23514" && msg.includes("person_fremd")) throw new AppError("invalid", "Diese Person gehört nicht zur Firma");
  if (code === "23514" && msg.includes("standort_fremd")) throw new AppError("invalid", "Dieser Standort gehört nicht zur Firma");
  if (code === "42501") throw new AppError("forbidden", "Keine Berechtigung");
  throw e;
}

// ---------- Schichten ----------

export type ShiftInput = {
  day: string; start: string; end: string; breakMinutes: number; userId: string | null; locationId: string | null; title: string; note: string;
};

const inputSchema = z.object({
  day: z.string().regex(dayRe, "Datum ungültig"),
  start: z.string().regex(/^\d{2}:\d{2}$/, "Beginn ungültig"),
  end: z.string().regex(/^\d{2}:\d{2}$/, "Ende ungültig"),
  breakMinutes: z.number().int("Pause ungültig").min(0, "Pause ungültig").max(600, "Pause ungültig"),
  userId: uuidOrNull,
  locationId: uuidOrNull,
  title: z.string().trim().max(80, "Titel ist zu lang"),
  note: z.string().trim().max(500, "Notiz ist zu lang"),
});

export function times(day: string, start: string, end: string, breakMinutes: number) {
  const span = zonedSpan(day, start, end);
  if (!span) throw new AppError("invalid", "Datum oder Uhrzeit ungültig");
  const { s, e } = span;
  if (breakMinutes * 60_000 >= e.getTime() - s.getTime()) throw new AppError("invalid", "Die Pause ist länger als die Schicht");
  return { s, e };
}

function parseInput(i: ShiftInput) {
  const p = inputSchema.safeParse(i);
  if (!p.success) throw new AppError("invalid", p.error.issues[0].message);
  return p.data;
}

export type Repeat = { weekdays: number[]; untilDay: string };

/** Legt eine Schicht an, bei `repeat` an den gewählten Wochentagen bis zum Enddatum (als Serie). Entwürfe. */
export async function createShift(c: PoolClient, actorId: string, companyId: string, input: ShiftInput, repeat?: Repeat): Promise<number> {
  await requireLead(c, companyId);
  const p = parseInput(input);
  const days: string[] = [p.day];
  let seriesId: string | null = null;
  if (repeat && repeat.weekdays.length) {
    if (!dayRe.test(repeat.untilDay) || repeat.untilDay < p.day) throw new AppError("invalid", "Das Enddatum der Wiederholung liegt vor dem Start");
    if (daysBetween(p.day, repeat.untilDay) > 370) throw new AppError("invalid", "Wiederholung: höchstens ein Jahr");
    days.length = 0;
    for (let d = p.day; d <= repeat.untilDay; d = addDays(d, 1)) if (repeat.weekdays.includes(weekday(d))) days.push(d);
    if (!days.length) throw new AppError("invalid", "Im gewählten Zeitraum liegt kein passender Wochentag");
    if (days.length > MAX_SERIES) throw new AppError("invalid", `Wiederholung: höchstens ${MAX_SERIES} Schichten auf einmal`);
    if (days.length > 1) seriesId = crypto.randomUUID();
  }
  for (const d of days) {
    const { s, e } = times(d, p.start, p.end, p.breakMinutes);
    await c.query("savepoint s");
    try {
      await c.query(
        `insert into shifts(company_id, location_id, user_id, starts_at, ends_at, break_minutes, title, note, series_id, created_by)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [companyId, p.locationId, p.userId, s, e, p.breakMinutes, p.title, p.note, seriesId, actorId],
      );
    } catch (err) {
      await c.query("rollback to savepoint s");
      dbError(err, d.split("-").reverse().join("."));
    }
  }
  return days.length;
}

export async function getShift(c: Db, id: string): Promise<Shift | null> {
  if (!z.uuid().safeParse(id).success) return null;
  const r = await c.query(`select ${COLS} from shifts where id = $1`, [id]);
  return r.rows[0] ? mapShift(r.rows[0]) : null;
}

export async function updateShift(c: PoolClient, companyId: string, id: string, input: ShiftInput) {
  await requireLead(c, companyId);
  const p = parseInput(input);
  const { s, e } = times(p.day, p.start, p.end, p.breakMinutes);
  await c.query("savepoint s");
  try {
    const r = await c.query(
      `update shifts set location_id=$3, user_id=$4, starts_at=$5, ends_at=$6, break_minutes=$7, title=$8, note=$9, updated_at=now()
       where id=$1 and company_id=$2`,
      [id, companyId, p.locationId, p.userId, s, e, p.breakMinutes, p.title, p.note],
    );
    if (!r.rowCount) throw new AppError("notfound", "Schicht nicht gefunden");
  } catch (err) {
    if (err instanceof AppError) throw err;
    await c.query("rollback to savepoint s");
    dbError(err);
  }
}

/** Verschieben per Ziehen/Tippen: neue Person (oder offen) und/oder neuer Tag, Uhrzeit und Dauer bleiben. */
export async function moveShift(c: PoolClient, companyId: string, id: string, target: { userId: string | null; day: string }) {
  await requireLead(c, companyId);
  if (!dayRe.test(target.day)) throw new AppError("invalid", "Datum ungültig");
  const u = uuidOrNull.safeParse(target.userId);
  if (!u.success) throw new AppError("invalid", "Person ungültig");
  const sh = await getShift(c, id);
  if (!sh || sh.companyId !== companyId) throw new AppError("notfound", "Schicht nicht gefunden");
  const start = zonedToUtc(target.day, fmtTime(sh.startsAt));
  if (!start) throw new AppError("invalid", "Datum ungültig");
  const end = new Date(start.getTime() + (sh.endsAt.getTime() - sh.startsAt.getTime()));
  await c.query("savepoint s");
  try {
    await c.query("update shifts set user_id=$3, starts_at=$4, ends_at=$5, updated_at=now() where id=$1 and company_id=$2", [id, companyId, u.data, start, end]);
  } catch (err) {
    await c.query("rollback to savepoint s");
    dbError(err, target.day.split("-").reverse().join("."));
  }
}

export async function deleteShift(c: PoolClient, companyId: string, id: string, scope: "one" | "series"): Promise<number> {
  await requireLead(c, companyId);
  const sh = await getShift(c, id);
  if (!sh || sh.companyId !== companyId) throw new AppError("notfound", "Schicht nicht gefunden");
  const r = scope === "series" && sh.seriesId
    ? await c.query("delete from shifts where company_id=$1 and series_id=$2 and starts_at >= $3", [companyId, sh.seriesId, sh.startsAt])
    : await c.query("delete from shifts where id=$1 and company_id=$2", [id, companyId]);
  return r.rowCount ?? 0;
}

/** Schichten einer Woche (Tage ab `fromDay`, `days` Stück). Mitglieder sehen nur Veröffentlichtes (Datenbank-Regel). */
export async function listShifts(c: Db, companyId: string, fromDay: string, days: number, locationId?: string | null): Promise<Shift[]> {
  const from = zonedToUtc(fromDay, "00:00")!;
  const to = zonedToUtc(addDays(fromDay, days), "00:00")!;
  const r = await c.query(
    `select ${COLS} from shifts where company_id = $1 and starts_at >= $2 and starts_at < $3
       and ($4::uuid is null or location_id = $4) order by starts_at, id`,
    [companyId, from, to, locationId ?? null],
  );
  return r.rows.map(mapShift);
}

export async function listPeople(c: Db, companyId: string): Promise<Person[]> {
  const r = await c.query("select user_id, name from plan_people($1)", [companyId]);
  return r.rows.map((x) => ({ userId: x.user_id, name: x.name }));
}

/** Eigene kommende Schichten (veröffentlicht) */
export async function listMyUpcoming(c: Db, userId: string, now: Date, limit = 20): Promise<Shift[]> {
  const r = await c.query(
    `select ${COLS} from shifts where user_id = $1 and ends_at > $2 and published order by starts_at limit $3`,
    [userId, now, limit],
  );
  return r.rows.map(mapShift);
}

// ---------- Woche kopieren, veröffentlichen ----------

/**
 * Kopiert alle Schichten der Woche ab `fromMonday` auf die folgenden `weeks` Wochen ab `toMonday` (als Entwurf).
 * Überschneidet sich eine kopierte Schicht mit einer anderen der Person oder ist die Person ausgeschieden, wird sie als offene Schicht angelegt.
 */
export async function copyWeek(
  c: PoolClient, actorId: string, companyId: string, fromMonday: string, toMonday: string, weeks: number, locationId?: string | null,
): Promise<{ created: number; open: number }> {
  await requireLead(c, companyId);
  if (!dayRe.test(fromMonday) || !dayRe.test(toMonday)) throw new AppError("invalid", "Datum ungültig");
  if (weekday(fromMonday) !== 1 || weekday(toMonday) !== 1) throw new AppError("invalid", "Bitte jeweils einen Montag wählen");
  if (!Number.isInteger(weeks) || weeks < 1 || weeks > 12) throw new AppError("invalid", "Anzahl Wochen: 1 bis 12");
  for (let k = 0; k < weeks; k++) if (addDays(toMonday, 7 * k) === fromMonday) throw new AppError("invalid", "Die Zielwoche ist die Quellwoche");
  const src = await listShifts(c, companyId, fromMonday, 7, locationId);
  let created = 0, open = 0;
  for (let k = 0; k < weeks; k++) {
    const target = addDays(toMonday, 7 * k);
    for (const sh of src) {
      const day = addDays(target, daysBetween(fromMonday, localDay(sh.startsAt)));
      const s = zonedToUtc(day, fmtTime(sh.startsAt))!;
      // Ende in Wandzeit übernehmen, sonst verschiebt die Zeitumstellung Nachtschichten um eine Stunde
      const e = zonedToUtc(addDays(day, daysBetween(localDay(sh.startsAt), localDay(sh.endsAt))), fmtTime(sh.endsAt))!;
      const ins = (userId: string | null) =>
        c.query(
          `insert into shifts(company_id, location_id, user_id, starts_at, ends_at, break_minutes, title, note, created_by)
           values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
          [companyId, sh.locationId, userId, s, e, sh.breakMinutes, sh.title, sh.note, actorId],
        );
      await c.query("savepoint s");
      try {
        await ins(sh.userId);
        created++;
      } catch (err) {
        await c.query("rollback to savepoint s");
        // Überschneidung oder Person nicht mehr in der Firma: als offene Schicht anlegen
        const x = err as { code?: string; message?: string };
        if (x.code !== "23P01" && !(x.code === "23514" && x.message?.includes("person_fremd"))) dbError(err);
        await ins(null);
        created++;
        open++;
      }
    }
  }
  return { created, open };
}

/** Veröffentlichen/Zurücknehmen. `users` (optional) bekommt die betroffenen Personen. */
export async function setPublished(c: PoolClient, companyId: string, fromDay: string, days: number, published: boolean, locationId?: string | null, users?: Set<string>): Promise<number> {
  await requireLead(c, companyId);
  if (!dayRe.test(fromDay)) throw new AppError("invalid", "Datum ungültig");
  const from = zonedToUtc(fromDay, "00:00")!;
  const to = zonedToUtc(addDays(fromDay, days), "00:00")!;
  const r = await c.query(
    `update shifts set published = $4, updated_at = now()
     where company_id = $1 and starts_at >= $2 and starts_at < $3 and published <> $4 and ($5::uuid is null or location_id = $5)
     returning user_id`,
    [companyId, from, to, published, locationId ?? null],
  );
  if (users) for (const row of r.rows) if (row.user_id) users.add(row.user_id);
  return r.rowCount ?? 0;
}

// ---------- Standorte und Vorlagen ----------

const nameSchema = z.string().trim().min(1, "Name fehlt").max(80, "Name ist zu lang");

export async function listLocations(c: Db, companyId: string): Promise<Location[]> {
  const r = await c.query("select id, name from locations where company_id = $1 order by lower(name)", [companyId]);
  return r.rows;
}

export async function createLocation(c: PoolClient, companyId: string, nameRaw: string) {
  await requireLead(c, companyId);
  const n = nameSchema.safeParse(nameRaw);
  if (!n.success) throw new AppError("invalid", n.error.issues[0].message);
  await c.query("savepoint s");
  try {
    await c.query("insert into locations(company_id, name) values ($1,$2)", [companyId, n.data]);
  } catch (e) {
    await c.query("rollback to savepoint s");
    if ((e as { code?: string }).code === "23505") throw new AppError("invalid", "Diesen Standort gibt es schon");
    dbError(e);
  }
}

export async function deleteLocation(c: PoolClient, companyId: string, id: string) {
  await requireLead(c, companyId);
  if (!z.uuid().safeParse(id).success) throw new AppError("invalid", "Standort ungültig");
  await c.query("delete from locations where id = $1 and company_id = $2", [id, companyId]);
}

export async function listTemplates(c: Db, companyId: string): Promise<Template[]> {
  const r = await c.query(
    "select id, name, to_char(start_time,'HH24:MI') as s, to_char(end_time,'HH24:MI') as e, break_minutes, location_id from shift_templates where company_id = $1 order by start_time, lower(name)",
    [companyId],
  );
  return r.rows.map((x) => ({ id: x.id, name: x.name, start: x.s, end: x.e, breakMinutes: x.break_minutes, locationId: x.location_id }));
}

export async function createTemplate(
  c: PoolClient, companyId: string, input: { name: string; start: string; end: string; breakMinutes: number; locationId: string | null },
) {
  await requireLead(c, companyId);
  const n = nameSchema.safeParse(input.name);
  if (!n.success) throw new AppError("invalid", n.error.issues[0].message);
  if (!/^\d{2}:\d{2}$/.test(input.start) || !/^\d{2}:\d{2}$/.test(input.end) || input.start === input.end) throw new AppError("invalid", "Beginn und Ende müssen verschieden sein");
  if (!Number.isInteger(input.breakMinutes) || input.breakMinutes < 0 || input.breakMinutes > 600) throw new AppError("invalid", "Pause ungültig");
  const loc = uuidOrNull.safeParse(input.locationId);
  if (!loc.success) throw new AppError("invalid", "Standort ungültig");
  await c.query("savepoint s");
  try {
    await c.query(
      "insert into shift_templates(company_id, name, start_time, end_time, break_minutes, location_id) values ($1,$2,$3,$4,$5,$6)",
      [companyId, n.data, input.start, input.end, input.breakMinutes, loc.data],
    );
  } catch (e) {
    await c.query("rollback to savepoint s");
    if ((e as { code?: string }).code === "23505") throw new AppError("invalid", "Diese Vorlage gibt es schon");
    if ((e as { code?: string }).code === "22007" || (e as { code?: string }).code === "22008") throw new AppError("invalid", "Uhrzeit ungültig");
    dbError(e);
  }
}

export async function deleteTemplate(c: PoolClient, companyId: string, id: string) {
  await requireLead(c, companyId);
  if (!z.uuid().safeParse(id).success) throw new AppError("invalid", "Vorlage ungültig");
  await c.query("savepoint s");
  try {
    await c.query("delete from shift_templates where id = $1 and company_id = $2", [id, companyId]);
  } catch (e) {
    await c.query("rollback to savepoint s");
    if ((e as { code?: string }).code === "23503") throw new AppError("invalid", "Die Vorlage wird in einem Schichtmodell verwendet");
    throw e;
  }
}

/** Netto-Minuten einer Schicht */
export const shiftMinutes = (s: Pick<Shift, "startsAt" | "endsAt" | "breakMinutes">) =>
  Math.max(0, Math.round((s.endsAt.getTime() - s.startsAt.getTime()) / 60000) - s.breakMinutes);
