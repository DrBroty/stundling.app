import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import { AppError, requireRole } from "./service";
import { assertDaysUnlocked } from "./approval";
import { zonedToUtc } from "./time";

type Db = Pool | PoolClient;

export type BookingKind = "auszahlung" | "korrektur" | "abschluss";
export const BOOKING_LABEL: Record<BookingKind, string> = { auszahlung: "Auszahlung", korrektur: "Korrektur", abschluss: "Jahresabschluss" };

export type Booking = { id: string; day: string; minutes: number; kind: BookingKind; note: string; byName: string | null; createdAt: Date };

/**
 * Buchung auf dem Stundenkonto (nur Inhaber und Leitung). `hours` mit Vorzeichen: minus = Stunden werden vom Konto genommen
 * (Auszahlung, Kappung beim Jahresabschluss), plus = Gutschrift. Auszahlung und Jahresabschluss sind immer minus.
 */
export async function addBooking(db: PoolClient, actorId: string, companyId: string, userId: string, input: { day: string; hours: number; kind: BookingKind; note: string }) {
  if ((await requireRole(db, actorId, companyId)) === "employee") throw new AppError("forbidden", "Keine Berechtigung");
  const p = z.object({
    day: z.string(), kind: z.enum(["auszahlung", "korrektur", "abschluss"]), note: z.string().trim().max(300, "Notiz ist zu lang"),
  }).safeParse(input);
  if (!p.success || !zonedToUtc(input.day, "00:00")) throw new AppError("invalid", "Eingabe ungültig");
  const minutes = Math.round(input.hours * 60);
  if (!Number.isFinite(input.hours) || minutes === 0 || Math.abs(minutes) > 600000) throw new AppError("invalid", "Bitte Stunden ungleich 0 eingeben");
  if (input.kind !== "korrektur" && minutes > 0) throw new AppError("invalid", "Auszahlung und Jahresabschluss ziehen Stunden ab (negativer Wert)");
  if (input.kind === "korrektur" && !p.data.note) throw new AppError("invalid", "Bitte eine Begründung angeben");
  const m = await db.query("select 1 from memberships where company_id=$1 and user_id=$2", [companyId, userId]);
  if (!m.rows[0]) throw new AppError("not_found", "Mitglied nicht gefunden");
  await assertDaysUnlocked(db, companyId, userId, input.day, input.day);
  await db.query(
    "insert into balance_bookings(company_id, user_id, day, minutes, kind, note, created_by) values ($1,$2,$3,$4,$5,$6,$7)",
    [companyId, userId, input.day, minutes, input.kind, p.data.note, actorId],
  );
}

export async function listBookings(db: Db, companyId: string, userId: string): Promise<Booking[]> {
  const r = await db.query(
    `select b.id, b.day::text as day, b.minutes, b.kind, b.note, b.created_at, u.name as by_name
     from balance_bookings b left join users u on u.id = b.created_by
     where b.company_id=$1 and b.user_id=$2 order by b.day desc, b.created_at desc`,
    [companyId, userId],
  );
  return r.rows.map((x) => ({ id: x.id, day: x.day, minutes: x.minutes, kind: x.kind, note: x.note, byName: x.by_name, createdAt: x.created_at }));
}

// ---------- Resturlaub-Verfall ----------

/** "MM-TT" oder "" (verfällt nie). Ohne Zeile der Firma gilt der 31. März (§ 7 Abs. 3 BUrlG). */
export async function getCarryoverExpiry(db: Db, companyId: string): Promise<string> {
  const r = await db.query("select carryover_expiry from company_policy where company_id=$1", [companyId]);
  return r.rows[0]?.carryover_expiry ?? "03-31";
}

export async function saveCarryoverExpiry(db: PoolClient, actorId: string, companyId: string, value: string) {
  if ((await requireRole(db, actorId, companyId)) === "employee") throw new AppError("forbidden", "Keine Berechtigung");
  if (value !== "" && !/^(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$/.test(value)) throw new AppError("invalid", "Datum ungültig");
  await db.query(
    `insert into company_policy(company_id, carryover_expiry) values ($1,$2)
     on conflict (company_id) do update set carryover_expiry=excluded.carryover_expiry, updated_at=now()`,
    [companyId, value],
  );
}
