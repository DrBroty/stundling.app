import { createHash } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import { AppError } from "./service";
import { addDays, localDay, monthRange, zonedToUtc } from "./time";

type Db = Pool | PoolClient;

/** Zeichenfläche der Unterschrift (Koordinaten der Striche) */
export const PAD = { w: 600, h: 200 };

export type Stroke = [number, number][];

const strokesSchema = z
  .array(z.array(z.tuple([z.number().min(0).max(PAD.w), z.number().min(0).max(PAD.h)])).min(2).max(600))
  .min(1, "Bitte zuerst unterschreiben")
  .max(30, "Zu viele Striche");

export function parseStrokes(raw: string): Stroke[] {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    throw new AppError("invalid", "Bitte zuerst unterschreiben");
  }
  const p = strokesSchema.safeParse(json);
  if (!p.success) throw new AppError("invalid", p.error.issues[0]?.message ?? "Unterschrift ungültig");
  const total = p.data.reduce((a, s) => a + s.length, 0);
  if (total > 4000) throw new AppError("invalid", "Die Unterschrift ist zu lang");
  return p.data.map((s) => s.map(([x, y]) => [Math.round(x * 10) / 10, Math.round(y * 10) / 10] as [number, number]));
}

type HashRow = { id: string; startedAt: Date; endedAt: Date | null; breakSeconds: number; note: string };

/** Fingerabdruck der Einträge eines Monats. Ändert sich ein Eintrag, ändert sich der Hash. */
export function hashEntries(rows: HashRow[]): string {
  const canon = [...rows]
    .sort((a, b) => a.startedAt.getTime() - b.startedAt.getTime() || a.id.localeCompare(b.id))
    .map((r) => [r.id, r.startedAt.toISOString(), r.endedAt?.toISOString() ?? null, r.breakSeconds, r.note]);
  return createHash("sha256").update(JSON.stringify(canon)).digest("hex");
}

export type SignerRole = "employee" | "lead";
export type Signature = { role: SignerRole; signerName: string | null; signedAt: Date; strokes: Stroke[]; valid: boolean };

export async function listSignatures(c: Db, companyId: string, userId: string, month: string, currentHash: string): Promise<Signature[]> {
  const r = await c.query(
    `select distinct on (s.signer_role) s.signer_role, s.signed_at, s.strokes, s.entries_hash, u.name
     from month_signatures s left join users u on u.id = s.signer_id
     where s.company_id = $1 and s.user_id = $2 and s.month = $3
     order by s.signer_role, s.signed_at desc`,
    [companyId, userId, month],
  );
  return r.rows.map((x) => ({
    role: x.signer_role, signerName: x.name, signedAt: x.signed_at, strokes: x.strokes, valid: x.entries_hash === currentHash,
  }));
}

export async function currentMonthHash(c: Db, companyId: string, userId: string, month: string): Promise<string> {
  const range = monthRange(month);
  if (!range) throw new AppError("invalid", "Monat ungültig");
  const r = await c.query(
    `select id, started_at, ended_at, break_seconds, note from work_entries
     where company_id = $1 and user_id = $2 and deleted_at is null and started_at >= $3 and started_at < $4`,
    [companyId, userId, zonedToUtc(range.first, "00:00")!, zonedToUtc(addDays(range.last, 1), "00:00")!],
  );
  return hashEntries(r.rows.map((x) => ({ id: x.id, startedAt: x.started_at, endedAt: x.ended_at, breakSeconds: x.break_seconds, note: x.note })));
}

/**
 * Unterschreibt den Monatsnachweis. role "employee" = die Person selbst, "lead" = Inhaber/Leitung für eine andere Person.
 * Nur nach Monatsende. Muss in `asUser` laufen.
 */
export async function signMonth(
  c: PoolClient, actorId: string, companyId: string, userId: string, month: string, role: SignerRole, strokesRaw: string, now = new Date(),
) {
  const range = monthRange(month);
  if (!range) throw new AppError("invalid", "Monat ungültig");
  if (role !== "employee" && role !== "lead") throw new AppError("invalid", "Ungültige Rolle");
  const strokes = parseStrokes(strokesRaw);
  if (range.last >= localDay(now)) throw new AppError("invalid", "Unterschreiben ist erst nach Monatsende möglich");
  const member = await c.query("select app_was_member($1,$2) as m, app_role_in($1) as r", [companyId, userId]);
  if (!member.rows[0].m) throw new AppError("forbidden", "Keine Berechtigung");
  if (role === "employee" && userId !== actorId) throw new AppError("forbidden", "Den eigenen Monat unterschreibt nur die Person selbst");
  if (role === "lead") {
    const r = member.rows[0].r;
    if (r !== "owner" && r !== "manager") throw new AppError("forbidden", "Keine Berechtigung");
    if (userId === actorId && r !== "owner") throw new AppError("forbidden", "Den eigenen Monat bestätigt eine andere Leitungsperson");
  }
  const hash = await currentMonthHash(c, companyId, userId, month);
  await c.query("savepoint s");
  try {
    await c.query(
      `insert into month_signatures(company_id, user_id, month, signer_id, signer_role, entries_hash, strokes)
       values ($1,$2,$3,$4,$5,$6,$7)`,
      [companyId, userId, month, actorId, role, hash, JSON.stringify(strokes)],
    );
  } catch (e) {
    await c.query("rollback to savepoint s");
    const code = (e as { code?: string }).code;
    if (code === "23505") throw new AppError("invalid", "Schon unterschrieben (die Einträge haben sich seitdem nicht geändert)");
    if (code === "42501") throw new AppError("forbidden", "Keine Berechtigung");
    throw e;
  }
}
