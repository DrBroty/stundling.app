import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import { AppError, firstError, requireRole } from "./service";

type Db = Pool | PoolClient;

export type Closure = { id: string; locationId: string | null; kind: "schliesstag" | "teamtag"; name: string; from: string; to: string };
export const KIND_LABEL = { schliesstag: "Schließtag", teamtag: "Teamtag" } as const;

export async function listClosures(db: Db, companyId: string, from: string, to: string): Promise<Closure[]> {
  const r = await db.query(
    "select id, location_id, kind, name, from_day::text as f, to_day::text as t from closure_days where company_id=$1 and to_day >= $2 and from_day <= $3 order by from_day, name",
    [companyId, from, to],
  );
  return r.rows.map((x) => ({ id: x.id, locationId: x.location_id, kind: x.kind, name: x.name, from: x.f, to: x.t }));
}

const schema = z.object({
  kind: z.enum(["schliesstag", "teamtag"], "Art ungültig"),
  name: z.string().trim().min(1, "Name fehlt").max(80, "Name ist zu lang"),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Datum ungültig"),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Datum ungültig"),
  locationId: z.union([z.uuid(), z.literal(""), z.null()]).transform((v) => v || null),
});

export async function createClosure(db: Db, actorId: string, companyId: string, input: z.input<typeof schema>) {
  if ((await requireRole(db, actorId, companyId)) === "employee") throw new AppError("forbidden", "Nur Leitung und Inhaber");
  const p = schema.safeParse(input);
  if (!p.success) throw new AppError("invalid", firstError(p.error));
  if (p.data.to < p.data.from) throw new AppError("invalid", "Das Ende liegt vor dem Beginn");
  if ((Date.parse(p.data.to) - Date.parse(p.data.from)) / 86400_000 > 60) throw new AppError("invalid", "Höchstens 60 Tage am Stück");
  await db.query("savepoint cl");
  try {
    await db.query(
      "insert into closure_days(company_id, location_id, kind, name, from_day, to_day) values ($1,$2,$3,$4,$5,$6)",
      [companyId, p.data.locationId, p.data.kind, p.data.name, p.data.from, p.data.to],
    );
  } catch (e) {
    await db.query("rollback to savepoint cl");
    const code = (e as { code?: string }).code;
    if (code === "23514") throw new AppError("invalid", "Standort gehört nicht zur Firma");
    if (code === "42501") throw new AppError("forbidden", "Keine Berechtigung");
    throw e;
  }
}

export async function deleteClosure(db: Db, actorId: string, companyId: string, id: string) {
  if ((await requireRole(db, actorId, companyId)) === "employee") throw new AppError("forbidden", "Nur Leitung und Inhaber");
  if (!z.uuid().safeParse(id).success) throw new AppError("invalid", "Eintrag ungültig");
  await db.query("delete from closure_days where id=$1 and company_id=$2", [id, companyId]);
}

/**
 * Schließ-/Teamtag, der an diesem Tag für den Standort gilt (sonst null).
 * Ohne Standort (firmenweit) zählt nur, was für die ganze Firma gilt: Ist ein Standort zu, arbeiten die anderen weiter.
 */
export function closedBy(closures: Closure[], locationId: string | null, day: string): Closure | null {
  return closures.find((c) => c.from <= day && day <= c.to && (c.locationId === null || c.locationId === locationId)) ?? null;
}
