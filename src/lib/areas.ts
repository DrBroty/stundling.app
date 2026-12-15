import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import { AppError, firstError, requireRole } from "./service";

type Db = Pool | PoolClient;

/** Farbtöne wie im Dienstplan: 1 Petrol, 2 Gelb, 3 Rot, 4 Grau, 0 Hellgrau. */
export const TONE_LABEL = ["Hellgrau", "Petrol", "Gelb", "Rot", "Grau"] as const;
export type Area = { id: string; name: string; tone: 0 | 1 | 2 | 3 | 4 };

export async function listAreas(db: Db, companyId: string): Promise<Area[]> {
  const r = await db.query("select id, name, tone from areas where company_id=$1 order by created_at, name", [companyId]);
  return r.rows.map((x) => ({ id: x.id, name: x.name, tone: x.tone }));
}

const schema = z.object({
  name: z.string().trim().min(1, "Name fehlt").max(40, "Name ist zu lang"),
  tone: z.number().int("Farbe ungültig").min(0, "Farbe ungültig").max(4, "Farbe ungültig"),
});

async function lead(db: Db, actorId: string, companyId: string) {
  if ((await requireRole(db, actorId, companyId)) === "employee") throw new AppError("forbidden", "Nur Leitung und Inhaber");
}

export async function createArea(db: Db, actorId: string, companyId: string, input: z.input<typeof schema>) {
  await lead(db, actorId, companyId);
  const p = schema.safeParse(input);
  if (!p.success) throw new AppError("invalid", firstError(p.error));
  await db.query("savepoint ar");
  try {
    await db.query("insert into areas(company_id, name, tone) values ($1,$2,$3)", [companyId, p.data.name, p.data.tone]);
  } catch (e) {
    await db.query("rollback to savepoint ar");
    if ((e as { code?: string }).code === "23505") throw new AppError("invalid", "Diesen Bereich gibt es schon");
    throw e;
  }
}

export async function setAreaTone(db: Db, actorId: string, companyId: string, id: string, tone: number) {
  await lead(db, actorId, companyId);
  if (!z.uuid().safeParse(id).success || !(Number.isInteger(tone) && tone >= 0 && tone <= 4)) throw new AppError("invalid", "Eingabe ungültig");
  await db.query("update areas set tone=$3 where id=$1 and company_id=$2", [id, companyId, tone]);
}

export async function deleteArea(db: Db, actorId: string, companyId: string, id: string) {
  await lead(db, actorId, companyId);
  if (!z.uuid().safeParse(id).success) throw new AppError("invalid", "Bereich ungültig");
  await db.query("delete from areas where id=$1 and company_id=$2", [id, companyId]);
}
