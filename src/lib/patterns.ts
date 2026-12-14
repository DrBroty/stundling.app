import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import { AppError } from "./service";
import { addDays, daysBetween } from "./time";
import { requireLead, times } from "./plan";

type Db = Pool | PoolClient;

export type Pattern = { id: string; name: string; length: number; days: (string | null)[] };

const dayRe = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DAYS = 364;

export async function listPatterns(c: Db, companyId: string): Promise<Pattern[]> {
  const p = await c.query("select id, name, length from shift_patterns where company_id = $1 order by lower(name)", [companyId]);
  const d = await c.query("select pattern_id, idx, template_id from shift_pattern_days where company_id = $1", [companyId]);
  return p.rows.map((x) => {
    const days: (string | null)[] = Array.from({ length: x.length }, () => null);
    for (const r of d.rows) if (r.pattern_id === x.id) days[r.idx] = r.template_id;
    return { id: x.id, name: x.name, length: x.length, days };
  });
}

/** `days`: je Tag die Vorlagen-ID oder null/"" für frei. Die Länge des Musters ist die Anzahl der Tage (1 bis 56). */
export async function createPattern(c: PoolClient, companyId: string, input: { name: string; days: (string | null)[] }) {
  await requireLead(c, companyId);
  const name = input.name.trim();
  if (name.length < 1 || name.length > 80) throw new AppError("invalid", "Name: 1 bis 80 Zeichen");
  if (input.days.length < 1 || input.days.length > 56) throw new AppError("invalid", "Ein Muster hat 1 bis 56 Tage");
  const ids = input.days.map((x) => (x ? x : null));
  for (const id of ids) if (id !== null && !z.uuid().safeParse(id).success) throw new AppError("invalid", "Vorlage ungültig");
  if (ids.every((x) => x === null)) throw new AppError("invalid", "Das Muster enthält keine Schicht");
  await c.query("savepoint s");
  try {
    const r = await c.query("insert into shift_patterns(company_id, name, length) values ($1,$2,$3) returning id", [companyId, name, ids.length]);
    for (let i = 0; i < ids.length; i++) {
      await c.query("insert into shift_pattern_days(pattern_id, company_id, idx, template_id) values ($1,$2,$3,$4)", [r.rows[0].id, companyId, i, ids[i]]);
    }
    return r.rows[0].id as string;
  } catch (e) {
    await c.query("rollback to savepoint s");
    const code = (e as { code?: string }).code;
    if (code === "23505") throw new AppError("invalid", "Ein Muster mit diesem Namen gibt es schon");
    if (code === "23514") throw new AppError("invalid", "Vorlage gehört nicht zur Firma");
    if (code === "42501") throw new AppError("forbidden", "Keine Berechtigung");
    throw e;
  }
}

export async function deletePattern(c: PoolClient, companyId: string, id: string) {
  await requireLead(c, companyId);
  if (!z.uuid().safeParse(id).success) throw new AppError("invalid", "Muster ungültig");
  await c.query("delete from shift_patterns where id = $1 and company_id = $2", [id, companyId]);
}

export type ApplyResult = { created: number; skippedOverlap: number; skippedAbsence: number };

/** Legt Entwurfs-Schichten nach dem Muster an: Tag 1 des Musters = `startDay`, dann wiederholend für `weeks` Wochen. */
export async function applyPattern(
  c: PoolClient, actorId: string, companyId: string, patternId: string, userId: string, startDay: string, weeks: number,
): Promise<ApplyResult> {
  await requireLead(c, companyId);
  if (!z.uuid().safeParse(patternId).success || !z.uuid().safeParse(userId).success) throw new AppError("invalid", "Angaben ungültig");
  if (!dayRe.test(startDay)) throw new AppError("invalid", "Startdatum ungültig");
  if (!Number.isInteger(weeks) || weeks < 1 || weeks > 52) throw new AppError("invalid", "Wochen: 1 bis 52");
  const pat = (await listPatterns(c, companyId)).find((p) => p.id === patternId);
  if (!pat) throw new AppError("not_found", "Muster nicht gefunden");
  const m = await c.query("select 1 from memberships where company_id = $1 and user_id = $2", [companyId, userId]);
  if (!m.rows[0]) throw new AppError("invalid", "Diese Person gehört nicht zur Firma");
  const tpl = await c.query(
    "select id, to_char(start_time,'HH24:MI') as s, to_char(end_time,'HH24:MI') as e, break_minutes, name, location_id from shift_templates where company_id = $1",
    [companyId],
  );
  const byId = new Map(tpl.rows.map((t) => [t.id as string, t]));
  const endDay = addDays(startDay, weeks * 7 - 1);
  const ab = await c.query(
    `select from_day::text as f, to_day::text as t from absences
     where company_id=$1 and user_id=$2 and status in ('genehmigt','gemeldet') and from_day <= $4 and to_day >= $3`,
    [companyId, userId, startDay, endDay],
  );
  const away = (d: string) => ab.rows.some((a) => a.f <= d && d <= a.t);
  const total = weeks * 7;
  if (total > MAX_DAYS) throw new AppError("invalid", "Zu viele Tage");
  const seriesId = crypto.randomUUID();
  const out: ApplyResult = { created: 0, skippedOverlap: 0, skippedAbsence: 0 };
  for (let i = 0; i < total; i++) {
    const d = addDays(startDay, i);
    const tid = pat.days[daysBetween(startDay, d) % pat.length];
    const t = tid ? byId.get(tid) : null;
    if (!t) continue;
    if (away(d)) { out.skippedAbsence++; continue; }
    const { s, e } = times(d, t.s, t.e, t.break_minutes);
    await c.query("savepoint s");
    try {
      await c.query(
        `insert into shifts(company_id, location_id, user_id, starts_at, ends_at, break_minutes, title, note, series_id, created_by)
         values ($1,$2,$3,$4,$5,$6,$7,'',$8,$9)`,
        [companyId, t.location_id, userId, s, e, t.break_minutes, t.name, seriesId, actorId],
      );
      out.created++;
    } catch (err) {
      await c.query("rollback to savepoint s");
      if ((err as { code?: string }).code === "23P01") out.skippedOverlap++;
      else throw err;
    }
  }
  return out;
}

export const patternLabel = (p: Pattern, names: Map<string, string>) =>
  p.days.map((id) => (id ? (names.get(id) ?? "?") : "frei")).join(" · ");
