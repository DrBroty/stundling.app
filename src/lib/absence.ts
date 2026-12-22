import { newId, openMed, sealMed } from "./pii";
import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import { addDays, daysBetween, fmtDay, localDay, weekday } from "./time";
import { getCarryoverExpiry } from "./balance";
import { holidaysBetween, workdays } from "./holidays";
import { AppError, requireRole } from "./service";
import type { Role } from "./roles";
import { assertDaysUnlocked } from "./approval";

type Db = Pool | PoolClient;

export type AbsenceType = "urlaub" | "krank" | "sonder" | "ausgleich";
export type AbsenceStatus = "beantragt" | "genehmigt" | "abgelehnt" | "storniert" | "gemeldet";
export type Attest = "keiner" | "nachgereicht" | "liegt_vor";

export const TYPE_LABEL: Record<AbsenceType, string> = { urlaub: "Urlaub", krank: "Krankmeldung", sonder: "Sonderurlaub", ausgleich: "Freizeitausgleich" };
export const STATUS_LABEL: Record<AbsenceStatus, string> = {
  beantragt: "beantragt", genehmigt: "genehmigt", abgelehnt: "abgelehnt", storniert: "storniert", gemeldet: "gemeldet",
};
export const ATTEST_LABEL: Record<Attest, string> = { keiner: "Kein Attest", nachgereicht: "Attest wird nachgereicht", liegt_vor: "Attest liegt vor" };

export type Absence = {
  id: string; companyId: string; userId: string; userName: string; type: AbsenceType; from: string; to: string;
  status: AbsenceStatus; note: string; attest: Attest; decisionNote: string; decidedByName: string | null; createdAt: Date; days: number;
};

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Datum ungültig")
  .refine((d) => !Number.isNaN(Date.parse(d)), "Datum ungültig")
  .refine((d) => d >= "2000-01-01" && d <= "2100-12-31", "Bitte das Jahr prüfen (2000 bis 2100)");

export async function companyState(db: Db, companyId: string): Promise<string> {
  const r = await db.query("select state from companies where id=$1", [companyId]);
  return r.rows[0]?.state ?? "";
}

export type HolidayRules = { state: string; extras: ReadonlySet<string> };
export type HolidayBook = { company: HolidayRules; of: (userId: string) => HolidayRules };

/**
 * Feiertagsregeln einer Firma: Bundesland je Person nach ihrem Standort (leer = wie Firma) plus die Zusatztage, die der Betrieb gewählt hat.
 * Mitarbeiter sehen nur ihren eigenen Standort, für andere gilt dann das Bundesland der Firma.
 */
export async function holidayBook(db: Db, companyId: string): Promise<HolidayBook> {
  const [c, o, m] = await Promise.all([
    db.query("select state from companies where id=$1", [companyId]),
    db.query("select key from holiday_options where company_id=$1 and enabled", [companyId]),
    db.query(
      `select s.user_id, l.state from member_settings s join locations l on l.id = s.location_id
       where s.company_id=$1 and l.state <> ''`,
      [companyId],
    ),
  ]);
  const extras = new Set<string>(o.rows.map((x) => x.key));
  const company = { state: (c.rows[0]?.state ?? "") as string, extras };
  const byUser = new Map<string, string>(m.rows.map((x) => [x.user_id, x.state]));
  return { company, of: (userId) => ({ state: byUser.get(userId) ?? company.state, extras }) };
}

type Row = Record<string, unknown>;
const SELECT = `a.id, a.company_id, a.user_id, u.name as user_name, a.type, a.from_day::text as from_day, a.to_day::text as to_day,
  a.status, a.note, a.attest, a.med_enc, a.decision_note, d.name as decided_by_name, a.created_at`;
const FROM = `from absences a join users u on u.id = a.user_id left join users d on d.id = a.decided_by`;

function map(r: Row, book: HolidayBook): Absence {
  const hr = book.of(r.user_id as string);
  const med = openMed(r.id as string, r as { med_enc: string | null; note: string; attest: string });
  return {
    id: r.id as string, companyId: r.company_id as string, userId: r.user_id as string, userName: r.user_name as string,
    type: r.type as AbsenceType, from: r.from_day as string, to: r.to_day as string, status: r.status as AbsenceStatus,
    note: med.note, attest: med.attest as Attest, decisionNote: r.decision_note as string,
    decidedByName: (r.decided_by_name as string) ?? null, createdAt: r.created_at as Date,
    days: workdays(r.from_day as string, r.to_day as string, hr.state, hr.extras),
  };
}

/** `forfeited`: verfallener Resturlaub (nach dem Stichtag, soweit er nicht bis dahin genommen wurde). */
export type VacationBalance = { year: number; entitlement: number; carryover: number; forfeited: number; expiry: string | null; taken: number; planned: number; remaining: number };

/** Resturlaub eines Jahres: Anspruch + Übertrag − genommen (genehmigt) − beantragt. */
export async function vacationBalance(db: Db, companyId: string, userId: string, year: number, now = new Date()): Promise<VacationBalance> {
  const hr = (await holidayBook(db, companyId)).of(userId);
  const s = await db.query("select vacation_days from member_settings where company_id=$1 and user_id=$2", [companyId, userId]);
  const entitlement = Number(s.rows[0]?.vacation_days ?? 30);
  const c = await db.query("select days from vacation_carryover where company_id=$1 and user_id=$2 and year=$3", [companyId, userId, year]);
  const carryover = Number(c.rows[0]?.days ?? 0);
  const a = await db.query(
    `select status, from_day::text as f, to_day::text as t from absences
     where company_id=$1 and user_id=$2 and type='urlaub' and status in ('beantragt','genehmigt')
       and from_day <= $4 and to_day >= $3`,
    [companyId, userId, `${year}-01-01`, `${year}-12-31`],
  );
  const md = await getCarryoverExpiry(db, companyId);
  const expiry = md ? `${year}-${md}` : null;
  let taken = 0, planned = 0, untilExpiry = 0;
  for (const r of a.rows) {
    const f = r.f < `${year}-01-01` ? `${year}-01-01` : r.f;
    const t = r.t > `${year}-12-31` ? `${year}-12-31` : r.t;
    const n = workdays(f, t, hr.state, hr.extras);
    if (r.status === "genehmigt") taken += n; else planned += n;
    if (expiry && f <= expiry) untilExpiry += workdays(f, t < expiry ? t : expiry, hr.state, hr.extras);
  }
  // Der Übertrag wird zuerst verbraucht. Nach dem Stichtag verfällt, was bis dahin nicht genommen oder eingeplant war.
  const forfeited = expiry && localDay(now) > expiry ? Math.max(0, carryover - untilExpiry) : 0;
  return { year, entitlement, carryover, forfeited, expiry, taken, planned, remaining: entitlement + carryover - forfeited - taken - planned };
}

export type AbsenceInput = { type: AbsenceType; from: string; to: string; note: string; attest?: Attest; userId?: string };

function dbError(e: unknown): never {
  const code = (e as { code?: string }).code;
  if (code === "23P01") throw new AppError("overlap", "In diesem Zeitraum gibt es schon eine Abwesenheit");
  if (code === "42501") throw new AppError("forbidden", "Keine Berechtigung");
  if (code === "23514") throw new AppError("invalid", "Eingabe ungültig");
  throw e;
}

/**
 * Antrag (Urlaub, Sonderurlaub) oder Krankmeldung.
 * Mitarbeiter: für sich selbst. Urlaub wird „beantragt“, Krankmeldung gilt sofort („gemeldet“).
 * Leitung/Inhaber können für andere eintragen: dann gilt Urlaub sofort als „genehmigt“.
 * Krank im Urlaub: Mit Attest wird der Urlaub in diesem Zeitraum gekürzt oder geteilt (§ 9 BUrlG), `info.shortened` meldet das.
 */
export async function createAbsence(db: PoolClient, actorId: string, companyId: string, input: AbsenceInput, info?: { shortened?: number }): Promise<string> {
  const role = await requireRole(db, actorId, companyId);
  const target = input.userId && input.userId !== actorId ? input.userId : actorId;
  if (target !== actorId && role === "employee") throw new AppError("forbidden", "Keine Berechtigung");
  const p = z.object({
    type: z.enum(["urlaub", "krank", "sonder", "ausgleich"]), from: day, to: day, note: z.string().trim().max(500, "Notiz ist zu lang"),
    attest: z.enum(["keiner", "nachgereicht", "liegt_vor"]).default("keiner"),
  }).safeParse(input);
  if (!p.success) throw new AppError("invalid", p.error.issues[0].message);
  const { type, from, to, note } = p.data;
  if (to < from) throw new AppError("invalid", "Das Ende liegt vor dem Beginn");
  if (daysBetween(from, to) > 366) throw new AppError("invalid", "Höchstens ein Jahr am Stück");
  const hr = (await holidayBook(db, companyId)).of(target);
  if (workdays(from, to, hr.state, hr.extras) === 0) throw new AppError("invalid", "Der Zeitraum enthält keinen Arbeitstag");
  await assertDaysUnlocked(db, companyId, target, from, to);
  const self = target === actorId;
  const status: AbsenceStatus = type === "krank" ? "gemeldet" : self ? "beantragt" : "genehmigt";
  if (type === "urlaub") {
    // Reicht der Resturlaub? (für jedes betroffene Jahr; die Leitung darf beim Eintragen für andere überziehen)
    if (self || role === "employee") {
      for (let y = Number(from.slice(0, 4)); y <= Number(to.slice(0, 4)); y++) {
        const b = await vacationBalance(db, companyId, target, y);
        const f = from < `${y}-01-01` ? `${y}-01-01` : from, t = to > `${y}-12-31` ? `${y}-12-31` : to;
        const need = workdays(f, t, hr.state, hr.extras);
        if (need > b.remaining) throw new AppError("no_balance", `Nicht genug Resturlaub in ${y}: ${fmtDays(b.remaining)} frei, ${fmtDays(need)} beantragt`);
      }
    }
  }
  if (type === "krank") await assertSickPossible(db, companyId, target, from, to, p.data.attest);
  await db.query("savepoint a");
  try {
    if (type === "krank") {
      const n = (await db.query("select absence_make_room($1,$2,$3,$4) as n", [companyId, target, from, to])).rows[0].n as number;
      if (info) info.shortened = n;
    }
    // Krankmeldungen: Notiz und Attest nur verschlüsselt speichern
    const id = newId();
    const krank = type === "krank";
    const r = await db.query(
      `insert into absences(id, company_id, user_id, type, from_day, to_day, status, note, attest, med_enc, created_by, decided_by, decided_at)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) returning id`,
      [id, companyId, target, type, from, to, status, krank ? "" : note, "keiner",
        krank ? sealMed(id, { note, attest: p.data.attest }) : null, actorId,
        status === "genehmigt" ? actorId : null, status === "genehmigt" ? new Date() : null],
    );
    return r.rows[0].id;
  } catch (e) {
    await db.query("rollback to savepoint a");
    return dbError(e);
  }
}

/** Verständliche Meldung, wenn eine Krankmeldung auf eine andere Abwesenheit trifft. Urlaub gibt es nur mit Attest zurück. */
async function assertSickPossible(db: Db, companyId: string, userId: string, from: string, to: string, attest: Attest) {
  const r = await db.query(
    `select type, from_day::text as f, to_day::text as t from absences
     where company_id=$1 and user_id=$2 and status in ('beantragt','genehmigt','gemeldet') and from_day <= $4 and to_day >= $3
     order by type = 'urlaub', from_day limit 1`,
    [companyId, userId, from, to],
  );
  const a = r.rows[0];
  if (!a) return;
  const span = a.f === a.t ? fmtDay(a.f) : `${fmtDay(a.f)} – ${fmtDay(a.t)}`;
  if (a.type === "krank") throw new AppError("overlap", `Für diese Zeit gibt es schon eine Krankmeldung (${span})`);
  if (a.type !== "urlaub") throw new AppError("overlap", `In dieser Zeit ist ${TYPE_LABEL[a.type as AbsenceType]} eingetragen (${span}). Bitte zuerst von der Leitung stornieren lassen.`);
  if (attest === "keiner") throw new AppError("attest", `In dieser Zeit ist Urlaub eingetragen (${span}). Die Urlaubstage gibt es nur mit Attest zurück. Bitte bei Attest „wird nachgereicht“ oder „liegt vor“ wählen.`);
}

export const fmtDays = (n: number) => `${String(n).replace(".", ",")} ${n === 1 ? "Tag" : "Tage"}`;

/** Genehmigen oder Ablehnen eines Urlaubsantrags. */
export async function decideAbsence(db: PoolClient, actorId: string, companyId: string, id: string, approve: boolean, noteRaw: string): Promise<{ userId: string; type: AbsenceType; from: string; to: string }> {
  const role = await requireRole(db, actorId, companyId);
  if (role === "employee") throw new AppError("forbidden", "Nur Leitung und Inhaber entscheiden");
  const note = z.string().trim().max(500, "Notiz ist zu lang").safeParse(noteRaw);
  if (!note.success) throw new AppError("invalid", note.error.issues[0].message);
  const a = await db.query("select user_id, type, status, from_day::text as f, to_day::text as t from absences where id=$1 and company_id=$2", [id, companyId]);
  const row = a.rows[0];
  if (!row) throw new AppError("not_found", "Antrag nicht gefunden");
  if (row.status !== "beantragt") throw new AppError("invalid", "Der Antrag ist schon entschieden");
  if (!approve && note.data.length < 3) throw new AppError("invalid", "Bitte einen kurzen Grund für die Ablehnung angeben");
  if (approve) await assertDaysUnlocked(db, companyId, row.user_id, row.f, row.t);
  await db.query("savepoint d");
  try {
    await db.query(
      "update absences set status=$3, decided_by=$4, decided_at=now(), decision_note=$5, updated_at=now() where id=$1 and company_id=$2",
      [id, companyId, approve ? "genehmigt" : "abgelehnt", actorId, note.data],
    );
  } catch (e) {
    await db.query("rollback to savepoint d");
    dbError(e);
  }
  return { userId: row.user_id as string, type: row.type as AbsenceType, from: row.f as string, to: row.t as string };
}

/** Begonnenen, genehmigten Urlaub kann die Person nicht selbst stornieren, sonst kämen genommene Tage zurück. Der Inhaber schon. */
export const canCancelOwn = (a: Pick<Absence, "status" | "from">, role: Role, today: string) =>
  a.status === "beantragt" || a.status === "gemeldet" || (a.status === "genehmigt" && (role === "owner" || a.from > today));

/** Stornieren: die Person selbst (siehe canCancelOwn), die Leitung für andere jederzeit. */
export async function cancelAbsence(db: PoolClient, actorId: string, companyId: string, id: string, now = new Date()) {
  const role = await requireRole(db, actorId, companyId);
  const a = await db.query("select status, user_id, from_day::text as f, to_day::text as t from absences where id=$1 and company_id=$2", [id, companyId]);
  if (!a.rows[0]) throw new AppError("not_found", "Eintrag nicht gefunden");
  if (!["beantragt", "genehmigt", "gemeldet"].includes(a.rows[0].status)) throw new AppError("invalid", "Schon storniert oder abgelehnt");
  if (a.rows[0].user_id === actorId && !canCancelOwn({ status: a.rows[0].status, from: a.rows[0].f }, role, localDay(now)))
    throw new AppError("started", "Diese Abwesenheit hat schon begonnen. Bitte wenden Sie sich an die Leitung.");
  if (a.rows[0].status !== "beantragt") await assertDaysUnlocked(db, companyId, a.rows[0].user_id, a.rows[0].f, a.rows[0].t);
  await db.query("savepoint c");
  try {
    const r = await db.query("update absences set status='storniert', updated_at=now() where id=$1 and company_id=$2", [id, companyId]);
    if (r.rowCount !== 1) throw new AppError("forbidden", "Keine Berechtigung");
  } catch (e) {
    await db.query("rollback to savepoint c");
    dbError(e);
  }
}

/** Attest-Hinweis nachtragen (Person selbst oder Leitung). */
export async function setAttest(db: PoolClient, actorId: string, companyId: string, id: string, attest: Attest) {
  await requireRole(db, actorId, companyId);
  if (!["keiner", "nachgereicht", "liegt_vor"].includes(attest)) throw new AppError("invalid", "Ungültig");
  const cur = await db.query("select med_enc, note, attest from absences where id=$1 and company_id=$2 and type='krank' and status='gemeldet' for update", [id, companyId]);
  if (cur.rowCount !== 1) throw new AppError("not_found", "Krankmeldung nicht gefunden");
  const med = openMed(id, cur.rows[0]);
  await db.query("update absences set med_enc=$3, attest='keiner', updated_at=now() where id=$1 and company_id=$2", [id, companyId, sealMed(id, { ...med, attest })]);
}

export async function listAbsences(db: Db, companyId: string, opts: { userId?: string; status?: AbsenceStatus[]; fromDay?: string; limit?: number } = {}): Promise<Absence[]> {
  const book = await holidayBook(db, companyId);
  const r = await db.query(
    `select ${SELECT} ${FROM}
     where a.company_id=$1 and ($2::uuid is null or a.user_id=$2) and ($3::text[] is null or a.status = any($3))
       and ($4::date is null or a.to_day >= $4)
     order by a.from_day desc, a.created_at desc limit $5`,
    [companyId, opts.userId ?? null, opts.status ?? null, opts.fromDay ?? null, opts.limit ?? 200],
  );
  return r.rows.map((x) => map(x, book));
}

export type TeamAbsence = { userId: string; name: string; kind: AbsenceType | "abwesend"; from: string; to: string };

export async function teamAbsences(db: Db, companyId: string, d1: string, d2: string): Promise<TeamAbsence[]> {
  const r = await db.query("select user_id, name, kind, from_day::text as f, to_day::text as t from team_absences($1,$2,$3)", [companyId, d1, d2]);
  return r.rows.map((x) => ({ userId: x.user_id, name: x.name, kind: x.kind, from: x.f, to: x.t }));
}

export async function setCarryover(db: Db, actorId: string, companyId: string, userId: string, year: number, days: number) {
  const role = await requireRole(db, actorId, companyId);
  if (role === "employee") throw new AppError("forbidden", "Keine Berechtigung");
  if (!(days >= 0 && days <= 366)) throw new AppError("invalid", "Resturlaub: 0 bis 366 Tage");
  await db.query(
    `insert into vacation_carryover(company_id,user_id,year,days) values ($1,$2,$3,$4)
     on conflict (company_id,user_id,year) do update set days=excluded.days`,
    [companyId, userId, year, days],
  );
}

export type AbsentShift = { shiftId: string; userId: string; kind: AbsenceType };

/** Schichten, die (nach ihrem Starttag) in einer gültigen Abwesenheit der Person liegen. Leitung: alle, sonst nur eigene (RLS). */
export async function absentShifts(db: Db, companyId: string, from: string, to: string, userId?: string | null): Promise<AbsentShift[]> {
  const r = await db.query(
    `select s.id, s.user_id, a.type from shifts s
     join absences a on a.company_id = s.company_id and a.user_id = s.user_id and a.status in ('genehmigt','gemeldet')
       and (s.starts_at at time zone 'Europe/Berlin')::date between a.from_day and a.to_day
     where s.company_id = $1 and a.from_day <= $3 and a.to_day >= $2
       and (s.starts_at at time zone 'Europe/Berlin')::date between $2 and $3 and ($4::uuid is null or s.user_id = $4)`,
    [companyId, from, to, userId ?? null],
  );
  return r.rows.map((x) => ({ shiftId: x.id, userId: x.user_id, kind: x.type }));
}

/** Zusatz für Erfolgsmeldungen, wenn Schichten in einer Abwesenheit liegen (sonst leer). */
export async function absentHint(db: Db, companyId: string, from: string, to: string, userId?: string | null): Promise<string> {
  const n = (await absentShifts(db, companyId, from, to, userId)).length;
  return n === 0 ? "" : n === 1 ? " Achtung: 1 Schicht liegt in einer Abwesenheit." : ` Achtung: ${n} Schichten liegen in einer Abwesenheit.`;
}

/** Tage mit Abwesenheit oder Feiertag, an denen kein Soll anfällt: Tag → Beschriftung. */
export async function freeDays(db: Db, companyId: string, userId: string, from: string, to: string): Promise<Map<string, string>> {
  const hr = (await holidayBook(db, companyId)).of(userId);
  const out = new Map<string, string>();
  for (const [d, n] of holidaysBetween(from, to, hr.state, hr.extras)) if (d >= from && d <= to) out.set(d, n);
  const r = await db.query(
    // Freizeitausgleich nimmt das Soll nicht weg: Der Tag zählt als Soll ohne Arbeit und baut das Konto ab.
    `select type, from_day::text as f, to_day::text as t from absences
     where company_id=$1 and user_id=$2 and status in ('genehmigt','gemeldet') and type <> 'ausgleich' and from_day <= $4 and to_day >= $3`,
    [companyId, userId, from, to],
  );
  for (const a of r.rows) {
    for (let d = a.f < from ? from : a.f; d <= a.t && d <= to; d = addDays(d, 1)) {
      const w = weekday(d);
      if (w >= 1 && w <= 5 && !out.has(d)) out.set(d, TYPE_LABEL[a.type as AbsenceType]);
    }
  }
  return out;
}

export async function setVacationDays(db: Db, actorId: string, companyId: string, userId: string, days: number) {
  const role = await requireRole(db, actorId, companyId);
  if (role === "employee") throw new AppError("forbidden", "Keine Berechtigung");
  if (!(days >= 0 && days <= 366)) throw new AppError("invalid", "Urlaubstage: 0 bis 366");
  const m = await db.query("select 1 from memberships where company_id=$1 and user_id=$2", [companyId, userId]);
  if (!m.rows[0]) throw new AppError("not_found", "Mitglied nicht gefunden");
  await db.query(
    `insert into member_settings(company_id,user_id,vacation_days) values ($1,$2,$3)
     on conflict (company_id,user_id) do update set vacation_days=excluded.vacation_days, updated_at=now()`,
    [companyId, userId, days],
  );
}
