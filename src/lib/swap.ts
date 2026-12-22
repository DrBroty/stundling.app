import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import { AppError } from "./service";

type Db = Pool | PoolClient;

export type SwapStatus = "offen" | "angenommen" | "genehmigt" | "abgelehnt" | "zurueckgezogen";
export const SWAP_LABEL: Record<SwapStatus, string> = {
  offen: "Offen", angenommen: "Wartet auf die Leitung", genehmigt: "Genehmigt", abgelehnt: "Abgelehnt", zurueckgezogen: "Zurückgezogen",
};

export type Swap = {
  id: string; companyId: string; shiftId: string; fromUser: string; fromName: string; toUser: string | null; toName: string | null;
  status: SwapStatus; note: string; decisionNote: string; createdAt: Date;
  startsAt: Date; endsAt: Date; title: string; locationId: string | null;
};

function dbError(e: unknown): never {
  const code = (e as { code?: string }).code;
  const msg = (e as { message?: string }).message ?? "";
  if (code === "23505") throw new AppError("duplicate", "Für diese Schicht läuft schon ein Tausch");
  if (code === "23P01") throw new AppError("overlap", "Die Person hat zu dieser Zeit schon eine andere Schicht");
  if (code === "23514" && msg.includes("zu_spaet")) throw new AppError("late", "Die Schicht hat schon begonnen");
  if (code === "23514" && msg.includes("nicht_offen")) throw new AppError("closed", "Dieser Tausch ist nicht mehr offen");
  if (code === "23514" && msg.includes("schicht_geaendert")) throw new AppError("changed", "Die Schicht wurde inzwischen geändert");
  if (code === "23514" && msg.includes("abwesend")) throw new AppError("absent", "An diesem Tag ist die übernehmende Person abwesend (Urlaub oder krank)");
  if (code === "23514" && msg.includes("person_fremd")) throw new AppError("invalid", "Diese Person gehört nicht zur Firma");
  if (code === "42501") throw new AppError("forbidden", msg.includes("nicht Ihre") ? "Das ist nicht Ihre veröffentlichte Schicht" : "Keine Berechtigung");
  throw e;
}

const uuid = (v: string, what: string) => { if (!z.uuid().safeParse(v).success) throw new AppError("invalid", `${what} ungültig`); };

async function call<T>(c: PoolClient, sql: string, params: unknown[]): Promise<T | undefined> {
  await c.query("savepoint w");
  try {
    return (await c.query(sql, params)).rows[0] as T | undefined;
  } catch (e) {
    await c.query("rollback to savepoint w");
    return dbError(e);
  }
}

/** Eigene veröffentlichte Schicht anbieten: offen für alle oder an eine bestimmte Person. */
export async function offerSwap(c: PoolClient, shiftId: string, toUserId: string | null, note: string): Promise<string> {
  uuid(shiftId, "Schicht");
  if (toUserId) uuid(toUserId, "Person");
  const n = z.string().trim().max(300, "Notiz ist zu lang").safeParse(note);
  if (!n.success) throw new AppError("invalid", n.error.issues[0].message);
  const r = await call<{ id: string }>(c, "select swap_offer($1,$2,$3) as id", [shiftId, toUserId, n.data]);
  return r!.id;
}

export async function takeSwap(c: PoolClient, swapId: string) { uuid(swapId, "Tausch"); await call(c, "select swap_take($1)", [swapId]); }
export async function withdrawSwap(c: PoolClient, swapId: string) { uuid(swapId, "Tausch"); await call(c, "select swap_withdraw($1)", [swapId]); }

export async function decideSwap(c: PoolClient, swapId: string, approve: boolean, note: string) {
  uuid(swapId, "Tausch");
  const n = z.string().trim().max(300, "Notiz ist zu lang").safeParse(note);
  if (!n.success) throw new AppError("invalid", n.error.issues[0].message);
  await call(c, "select swap_decide($1,$2,$3)", [swapId, approve, n.data]);
}

/** Tausche der Firma: laufende (offen, angenommen) und die letzten entschiedenen. Nur für künftige Schichten oder kürzlich entschiedene. */
export async function listSwaps(c: Db, companyId: string, now = new Date()): Promise<Swap[]> {
  const r = await c.query(
    `select w.id, w.company_id, w.shift_id, w.from_user, w.to_user, w.status, w.note, w.decision_note, w.created_at,
            s.starts_at, s.ends_at, s.title, s.location_id,
            (select name from plan_people($1) p where p.user_id = w.from_user) as from_name,
            (select name from plan_people($1) p where p.user_id = w.to_user) as to_name
     from shift_swaps w join shifts s on s.id = w.shift_id
     where w.company_id = $1 and ((w.status in ('offen','angenommen') and s.starts_at > $2) or (w.status in ('genehmigt','abgelehnt') and w.updated_at > $2::timestamptz - interval '14 days'))
     order by s.starts_at limit 100`,
    [companyId, now],
  );
  return r.rows.map((x) => ({
    id: x.id, companyId: x.company_id, shiftId: x.shift_id, fromUser: x.from_user, fromName: x.from_name ?? "Unbekannt", toUser: x.to_user, toName: x.to_name ?? null,
    status: x.status, note: x.note, decisionNote: x.decision_note, createdAt: x.created_at, startsAt: x.starts_at, endsAt: x.ends_at, title: x.title, locationId: x.location_id,
  }));
}
