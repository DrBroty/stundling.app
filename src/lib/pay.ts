import type { Pool, PoolClient } from "pg";
import { AppError, requireRole } from "./service";
import type { Surcharge } from "./arbzg";

type Db = Pool | PoolClient;

/** Gesetzlicher Mindestlohn je Jahr (Euro pro Stunde). Daraus folgt die Minijob-Grenze. */
const MINDESTLOHN: Record<number, number> = { 2026: 13.9, 2027: 14.6 };

export function minimumWage(year: number): number {
  const known = Object.keys(MINDESTLOHN).map(Number);
  const y = Math.max(...known.filter((k) => k <= year), Math.min(...known));
  return MINDESTLOHN[y];
}

/** Minijob-Grenze pro Monat in Cent: Mindestlohn × 130 ÷ 3, auf volle Euro aufgerundet (§ 8 SGB IV). */
export function minijobMonthLimitCents(year: number): number {
  return Math.ceil((minimumWage(year) * 130) / 3) * 100;
}
/** Jahresgrenze: 12 × Monatsgrenze. Sie ist die eigentliche Grenze, einzelne Monate dürfen darüber liegen. */
export const minijobYearLimitCents = (year: number) => minijobMonthLimitCents(year) * 12;

export type PayRules = { nightPct: number; sundayPct: number; holidayPct: number };
export const DEFAULT_RULES: PayRules = { nightPct: 25, sundayPct: 50, holidayPct: 125 };
export type MemberPay = { hourlyCents: number; minijob: boolean };

/**
 * Bruttoschätzung eines Monats in Cent: Grundlohn für alle Ist-Stunden plus Zuschläge.
 * Fällt ein Sonntag auf einen Feiertag, gilt dort nur der höhere Zuschlag. Nacht kommt dazu.
 * Ohne Arbeitgeberanteile (Sozialversicherung) und ohne Steuer.
 */
export function grossCents(istMin: number, s: Surcharge, pay: MemberPay, rules: PayRules): { base: number; extra: number; total: number } {
  const h = pay.hourlyCents / 60; // Cent pro Minute
  const base = Math.round(istMin * h);
  const both = Math.min(s.sundayHolidayMin, s.sundayMin, s.holidayMin);
  const sundayOnly = s.sundayMin - both, holidayOnly = s.holidayMin - both;
  const rate = Math.max(rules.sundayPct, rules.holidayPct);
  const extra = Math.round(h * (s.nightMin * rules.nightPct + sundayOnly * rules.sundayPct + holidayOnly * rules.holidayPct + both * rate) / 100);
  return { base, extra, total: base + extra };
}

export async function getRules(db: Db, companyId: string): Promise<PayRules> {
  const r = await db.query("select night_pct, sunday_pct, holiday_pct from company_pay where company_id=$1", [companyId]);
  const x = r.rows[0];
  return x ? { nightPct: x.night_pct, sundayPct: x.sunday_pct, holidayPct: x.holiday_pct } : DEFAULT_RULES;
}

export async function saveRules(db: PoolClient, actorId: string, companyId: string, rules: PayRules) {
  if ((await requireRole(db, actorId, companyId)) === "employee") throw new AppError("forbidden", "Keine Berechtigung");
  for (const v of [rules.nightPct, rules.sundayPct, rules.holidayPct]) {
    if (!(Number.isInteger(v) && v >= 0 && v <= 300)) throw new AppError("invalid", "Zuschläge: ganze Prozent von 0 bis 300");
  }
  await db.query(
    `insert into company_pay(company_id, night_pct, sunday_pct, holiday_pct) values ($1,$2,$3,$4)
     on conflict (company_id) do update set night_pct=excluded.night_pct, sunday_pct=excluded.sunday_pct, holiday_pct=excluded.holiday_pct, updated_at=now()`,
    [companyId, rules.nightPct, rules.sundayPct, rules.holidayPct],
  );
}

/** Löhne aller Personen der Firma (nur Leitung/Inhaber, sonst liefert RLS nichts). */
export async function listPay(db: Db, companyId: string): Promise<Map<string, MemberPay>> {
  const r = await db.query("select user_id, hourly_cents, minijob from member_pay where company_id=$1", [companyId]);
  return new Map(r.rows.map((x) => [x.user_id as string, { hourlyCents: x.hourly_cents as number, minijob: x.minijob as boolean }]));
}

export async function getPay(db: Db, companyId: string, userId: string): Promise<MemberPay> {
  return (await listPay(db, companyId)).get(userId) ?? { hourlyCents: 0, minijob: false };
}

export async function savePay(db: PoolClient, actorId: string, companyId: string, userId: string, input: { hourlyEuro: number; minijob: boolean }) {
  if ((await requireRole(db, actorId, companyId)) === "employee") throw new AppError("forbidden", "Keine Berechtigung");
  const cents = Math.round(input.hourlyEuro * 100);
  if (!(Number.isFinite(input.hourlyEuro) && cents >= 0 && cents <= 100000)) throw new AppError("invalid", "Stundenlohn: 0 bis 1.000 Euro");
  const m = await db.query("select 1 from memberships where company_id=$1 and user_id=$2", [companyId, userId]);
  if (!m.rows[0]) throw new AppError("not_found", "Mitglied nicht gefunden");
  await db.query(
    `insert into member_pay(company_id, user_id, hourly_cents, minijob) values ($1,$2,$3,$4)
     on conflict (company_id, user_id) do update set hourly_cents=excluded.hourly_cents, minijob=excluded.minijob, updated_at=now()`,
    [companyId, userId, cents, input.minijob],
  );
}

export const euro = (cents: number) => (cents / 100).toLocaleString("de-DE", { style: "currency", currency: "EUR" });
