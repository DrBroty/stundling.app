import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import { setCarryover } from "./absence";
import { zonedToUtc } from "./time";
import { AppError, firstError, requireRole, type Member } from "./service";

type Db = Pool | PoolClient;

export type Employment = Member & {
  weeklyMinutes: number; vacationDays: number; carryover: number; balanceStartMinutes: number; startDay: string | null;
  personnelNo: string; jobTitle: string; entryDate: string | null; qualification: string; springer: boolean; locationId: string | null;
  street: string; zip: string; city: string; phone: string; birthday: string | null;
};

/** Stammdaten einer Person für Leitung/Inhaber (RLS: nur Mitglieder der eigenen Firma sind sichtbar). */
export async function getEmployment(db: Db, companyId: string, userId: string, year: number): Promise<Employment | null> {
  const r = await db.query(
    `select u.id as "userId", u.name, u.email, m.role, u.street, u.zip, u.city, u.phone, u.birthday::text as birthday,
            coalesce(s.weekly_minutes, 2400) as weekly, coalesce(s.vacation_days, 30) as vac, coalesce(s.balance_start_minutes, 0) as bal,
            s.start_date::text as start_day, coalesce(s.personnel_no, '') as pno, coalesce(s.job_title, '') as job, s.entry_date::text as entry,
            coalesce(c.days, 0) as carry, coalesce(s.qualification, '') as qual, coalesce(s.springer, false) as spr, s.location_id as loc
     from memberships m join users u on u.id = m.user_id
     left join member_settings s on s.company_id = m.company_id and s.user_id = m.user_id
     left join vacation_carryover c on c.company_id = m.company_id and c.user_id = m.user_id and c.year = $3
     where m.company_id = $1 and m.user_id = $2`,
    [companyId, userId, year],
  );
  const x = r.rows[0];
  if (!x) return null;
  return {
    userId: x.userId, name: x.name, email: x.email, role: x.role, street: x.street, zip: x.zip, city: x.city, phone: x.phone, birthday: x.birthday,
    weeklyMinutes: x.weekly, vacationDays: Number(x.vac), carryover: Number(x.carry), balanceStartMinutes: x.bal, startDay: x.start_day,
    personnelNo: x.pno, jobTitle: x.job, entryDate: x.entry, qualification: x.qual, springer: x.spr, locationId: x.loc ?? null,
  };
}

export type EmploymentInput = {
  weeklyHours: number; vacationDays: number; carryover: number; carryoverYear: number; balanceStartHours: number; startDay: string;
  personnelNo: string; jobTitle: string; entryDate: string; qualification: string; springer: boolean;
  /** Standort der Person (bestimmt die Feiertage); undefined = unverändert */
  locationId?: string | null;
};

const textSchema = z.object({
  personnelNo: z.string().trim().max(40, "Personalnummer ist zu lang"),
  jobTitle: z.string().trim().max(80, "Position ist zu lang"),
});

/** Vertragsdaten ändern: nur Leitung und Inhaber. */
export async function saveEmployment(db: PoolClient, actorId: string, companyId: string, userId: string, input: EmploymentInput) {
  if ((await requireRole(db, actorId, companyId)) === "employee") throw new AppError("forbidden", "Keine Berechtigung");
  const t = textSchema.safeParse(input);
  if (!t.success) throw new AppError("invalid", firstError(t.error));
  const weekly = Math.round(input.weeklyHours * 60), bal = Math.round(input.balanceStartHours * 60);
  if (!(weekly >= 0 && weekly <= 4200)) throw new AppError("invalid", "Wochenstunden: 0 bis 70");
  if (!(Math.abs(bal) <= 600000)) throw new AppError("invalid", "Startsaldo ist zu groß");
  if (!(input.vacationDays >= 0 && input.vacationDays <= 366)) throw new AppError("invalid", "Urlaubstage: 0 bis 366");
  if (!zonedToUtc(input.startDay, "00:00")) throw new AppError("invalid", "„Zählt ab“ ist ungültig");
  if (!["", "fachkraft", "ergaenzung", "hilfskraft"].includes(input.qualification)) throw new AppError("invalid", "Qualifikation ungültig");
  if (input.entryDate && !zonedToUtc(input.entryDate, "00:00")) throw new AppError("invalid", "Eintrittsdatum ungültig");
  const m = await db.query("select 1 from memberships where company_id=$1 and user_id=$2", [companyId, userId]);
  if (!m.rows[0]) throw new AppError("not_found", "Mitglied nicht gefunden");
  if (input.locationId && !z.uuid().safeParse(input.locationId).success) throw new AppError("invalid", "Standort ungültig");
  if (input.locationId) {
    const l = await db.query("select 1 from locations where id=$1 and company_id=$2", [input.locationId, companyId]);
    if (!l.rows[0]) throw new AppError("invalid", "Standort gehört nicht zur Firma");
  }
  await db.query(
    `insert into member_settings(company_id, user_id, weekly_minutes, balance_start_minutes, start_date, vacation_days, personnel_no, job_title, entry_date, qualification, springer, location_id)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
     on conflict (company_id, user_id) do update set weekly_minutes=excluded.weekly_minutes, balance_start_minutes=excluded.balance_start_minutes,
       start_date=excluded.start_date, vacation_days=excluded.vacation_days, personnel_no=excluded.personnel_no, job_title=excluded.job_title,
       entry_date=excluded.entry_date, qualification=excluded.qualification, springer=excluded.springer,
       location_id=case when $13 then excluded.location_id else member_settings.location_id end, updated_at=now()`,
    [companyId, userId, weekly, bal, input.startDay, input.vacationDays, t.data.personnelNo, t.data.jobTitle, input.entryDate || null, input.qualification, input.springer, input.locationId || null, input.locationId !== undefined],
  );
  await setCarryover(db, actorId, companyId, userId, input.carryoverYear, input.carryover);
}
