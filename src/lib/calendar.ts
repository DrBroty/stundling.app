import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import { AppError, firstError, requireRole } from "./service";

type Db = Pool | PoolClient;

export const CATEGORIES = ["reservierung", "veranstaltung", "termin", "intern", "sonstiges"] as const;
export type Category = (typeof CATEGORIES)[number];
export const CATEGORY_LABEL: Record<Category, string> = { reservierung: "Reservierung", veranstaltung: "Veranstaltung", termin: "Termin", intern: "Intern", sonstiges: "Sonstiges" };

export type CalendarEntry = { id: string; day: string; time: string | null; title: string; category: Category; note: string };

export async function listCalendar(db: Db, companyId: string, from: string, to: string): Promise<CalendarEntry[]> {
  const r = await db.query(
    "select id, day::text as day, to_char(start_time, 'HH24:MI') as t, title, category, note from calendar_entries where company_id=$1 and day between $2 and $3 order by day, start_time nulls first, title",
    [companyId, from, to],
  );
  return r.rows.map((x) => ({ id: x.id, day: x.day, time: x.t, title: x.title, category: x.category, note: x.note }));
}

const schema = z.object({
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Datum ungültig"),
  time: z.union([z.string().regex(/^\d{2}:\d{2}$/, "Uhrzeit ungültig"), z.literal(""), z.null()]).transform((v) => v || null),
  title: z.string().trim().min(1, "Titel fehlt").max(80, "Titel ist zu lang"),
  category: z.enum(CATEGORIES, "Art ungültig"),
  note: z.string().trim().max(500, "Notiz ist zu lang"),
});

export async function createCalendarEntry(db: Db, actorId: string, companyId: string, input: z.input<typeof schema>) {
  if ((await requireRole(db, actorId, companyId)) === "employee") throw new AppError("forbidden", "Nur Leitung und Inhaber");
  const p = schema.safeParse(input);
  if (!p.success) throw new AppError("invalid", firstError(p.error));
  if (Number.isNaN(Date.parse(p.data.day))) throw new AppError("invalid", "Datum ungültig");
  await db.query(
    "insert into calendar_entries(company_id, day, start_time, title, category, note, created_by) values ($1,$2,$3,$4,$5,$6,$7)",
    [companyId, p.data.day, p.data.time, p.data.title, p.data.category, p.data.note, actorId],
  );
}

export async function deleteCalendarEntry(db: Db, actorId: string, companyId: string, id: string) {
  if ((await requireRole(db, actorId, companyId)) === "employee") throw new AppError("forbidden", "Nur Leitung und Inhaber");
  if (!z.uuid().safeParse(id).success) throw new AppError("invalid", "Eintrag ungültig");
  await db.query("delete from calendar_entries where id=$1 and company_id=$2", [id, companyId]);
}
