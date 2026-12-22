import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import { AppError, firstError, requireRole } from "./service";
import { coverage, type Rule, type StaffShift } from "./staffing";
import { listShifts } from "./plan";
import { teamAbsences } from "./absence";
import { closedBy, listClosures } from "./closures";
import { addDays } from "./time";

type Db = Pool | PoolClient;

export const QUAL_LABEL = { "": "Nicht angegeben", fachkraft: "Fachkraft", ergaenzung: "Ergänzungskraft", hilfskraft: "Hilfskraft" } as const;
export type Qualification = keyof typeof QUAL_LABEL;

async function requireLead(db: Db, actorId: string, companyId: string) {
  if ((await requireRole(db, actorId, companyId)) === "employee") throw new AppError("forbidden", "Nur Leitung und Inhaber");
}

export async function listRules(db: Db, companyId: string): Promise<Rule[]> {
  const r = await db.query(
    `select id, name, location_id, children, ratio, to_char(from_time,'HH24:MI') as f, to_char(to_time,'HH24:MI') as t, weekdays, min_qualified
     from staffing_rules where company_id=$1 order by lower(name), created_at`,
    [companyId],
  );
  return r.rows.map((x) => ({
    id: x.id, name: x.name, locationId: x.location_id, children: x.children, ratio: Number(x.ratio), from: x.f, to: x.t,
    weekdays: x.weekdays.map(Number), minQualified: x.min_qualified,
  }));
}

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Uhrzeit ungültig");
const ruleSchema = z.object({
  name: z.string().trim().min(1, "Name fehlt").max(80, "Name ist zu lang"),
  locationId: z.uuid().nullable(),
  children: z.number().int("Anzahl muss eine ganze Zahl sein").min(0).max(500, "Anzahl ist zu groß"),
  ratio: z.number().gt(0, "Schlüssel muss größer als 0 sein").max(100, "Schlüssel ist zu groß"),
  from: time, to: time,
  weekdays: z.array(z.number().int().min(0).max(6)).min(1, "Bitte mindestens einen Wochentag wählen"),
  minQualified: z.number().int().min(0).max(100),
}).refine((r) => r.to > r.from, { message: "Das Ende muss nach dem Beginn liegen", path: ["to"] });

export type RuleInput = Omit<Rule, "id">;

export async function createRule(db: PoolClient, actorId: string, companyId: string, input: RuleInput): Promise<void> {
  await requireLead(db, actorId, companyId);
  const p = ruleSchema.safeParse(input);
  if (!p.success) throw new AppError("invalid", firstError(p.error));
  const d = p.data;
  await db.query("savepoint r");
  try {
    await db.query(
      `insert into staffing_rules(company_id,location_id,name,children,ratio,from_time,to_time,weekdays,min_qualified)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [companyId, d.locationId, d.name, d.children, d.ratio, d.from, d.to, [...new Set(d.weekdays)].sort(), d.minQualified],
    );
  } catch (e) {
    await db.query("rollback to savepoint r");
    if ((e as { code?: string }).code === "23514") throw new AppError("invalid", "Eingabe ungültig");
    if ((e as { code?: string }).code === "42501") throw new AppError("forbidden", "Keine Berechtigung");
    throw e;
  }
}

export async function deleteRule(db: Db, actorId: string, companyId: string, id: string) {
  await requireLead(db, actorId, companyId);
  if (!z.uuid().safeParse(id).success) throw new AppError("invalid", "Regel ungültig");
  await db.query("delete from staffing_rules where id=$1 and company_id=$2", [id, companyId]);
}

/** Qualifikation und Springer-Kennzeichen aller Mitglieder (nur Leitung/Inhaber sehen alle Zeilen). */
export async function listStaffInfo(db: Db, companyId: string): Promise<{ qualified: Set<string>; springers: string[]; names: Map<string, string> }> {
  const r = await db.query(
    `select m.user_id, u.name, coalesce(s.qualification,'') as q, coalesce(s.springer,false) as sp
     from memberships m join users u on u.id=m.user_id
     left join member_settings s on s.company_id=m.company_id and s.user_id=m.user_id
     where m.company_id=$1 order by u.name`,
    [companyId],
  );
  return {
    qualified: new Set(r.rows.filter((x) => x.q === "fachkraft").map((x) => x.user_id as string)),
    springers: r.rows.filter((x) => x.sp).map((x) => x.user_id as string),
    names: new Map(r.rows.map((x) => [x.user_id as string, x.name as string])),
  };
}

/** Anzahl Lücken (Mindestbesetzung) in einer Woche; für die Meldung an die Leitung beim Veröffentlichen. */
export async function weekGapCount(c: Db, companyId: string, monday: string): Promise<number> {
  const rules = await listRules(c, companyId);
  if (rules.length === 0) return 0;
  const info = await listStaffInfo(c, companyId);
  const shifts = await listShifts(c, companyId, addDays(monday, -1), 8, null); // ab Sonntag: Nachtschicht in den Montag
  const away = await teamAbsences(c, companyId, monday, addDays(monday, 6));
  const staff: StaffShift[] = shifts.map((s) => ({ userId: s.userId, start: s.startsAt, end: s.endsAt, locationId: s.locationId }));
  const closures = await listClosures(c, companyId, monday, addDays(monday, 6));
  const closed = (loc: string | null, day: string) => closedBy(closures, loc, day)?.name ?? null;
  let n = 0;
  for (let i = 0; i < 7; i++) {
    const d = addDays(monday, i);
    const absent = new Set(away.filter((a) => a.from <= d && a.to >= d).map((a) => a.userId));
    for (const r of rules) n += coverage(r, d, staff, { qualified: info.qualified, absent, closed }).gaps.length;
  }
  return n;
}
