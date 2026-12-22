import { createHmac, randomInt } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import { AppError, requireRole } from "./service";
import { sha } from "./terminal";
import { asUser } from "./db";
import { applyStampEvent, getRunning } from "./worktime";

type Db = Pool | PoolClient;

/** Schlüssel für den PIN-Hash. Ohne eigenen PIN_KEY gilt der DATA_KEY (Wechsel des Schlüssels macht alle PINs ungültig). */
function pepper(): string {
  const k = process.env.PIN_KEY ?? process.env.DATA_KEY;
  if (!k) throw new Error("PIN_KEY oder DATA_KEY fehlt");
  return k;
}

/** HMAC der PIN. Eindeutig ist sie nur innerhalb einer Firma (Datenbank: unique company_id + pin_hash). */
export const pinHash = (pin: string) => createHmac("sha256", pepper()).update(`pin:${pin}`).digest("hex");

const newPin = () => String(randomInt(0, 1_000_000)).padStart(6, "0");

/**
 * Neue PIN für eine Person (sie selbst oder Leitung/Inhaber). Gibt die PIN einmalig zurück, gespeichert wird nur der Hash.
 * Ist die Zufalls-PIN in der Firma schon vergeben, wird neu gewürfelt.
 */
export async function resetPin(db: PoolClient, actorId: string, companyId: string, userId: string): Promise<string> {
  if (!z.uuid().safeParse(userId).success) throw new AppError("invalid", "Person ungültig");
  const role = await requireRole(db, actorId, companyId);
  if (userId !== actorId && role === "employee") throw new AppError("forbidden", "Keine Berechtigung");
  for (let i = 0; i < 20; i++) {
    const pin = newPin();
    await db.query("savepoint p");
    try {
      await db.query("select pin_set($1,$2,$3)", [companyId, userId, pinHash(pin)]);
      return pin;
    } catch (e) {
      await db.query("rollback to savepoint p");
      const code = (e as { code?: string }).code;
      if (code === "23505") continue;
      if (code === "42501") throw new AppError("forbidden", "Keine Berechtigung");
      if (code === "23514") throw new AppError("not_found", "Person gehört nicht zur Firma");
      throw e;
    }
  }
  throw new AppError("invalid", "Keine freie PIN gefunden, bitte erneut versuchen");
}

export async function clearPin(db: PoolClient, actorId: string, companyId: string, userId: string) {
  if (!z.uuid().safeParse(userId).success) throw new AppError("invalid", "Person ungültig");
  const role = await requireRole(db, actorId, companyId);
  if (userId !== actorId && role === "employee") throw new AppError("forbidden", "Keine Berechtigung");
  await db.query("select pin_set($1,$2,null)", [companyId, userId]);
}

export type PinInfo = { userId: string; setAt: Date } ;
/** Wer hat eine PIN? (Eigene, bzw. alle der Firma für Leitung.) Die PIN selbst ist nie lesbar. */
export async function listPins(db: Db, companyId: string): Promise<Map<string, Date>> {
  const r = await db.query("select user_id, set_at from member_pins where company_id=$1", [companyId]);
  return new Map(r.rows.map((x) => [x.user_id as string, x.set_at as Date]));
}

export async function setTerminalPinEnabled(db: Db, actorId: string, companyId: string, id: string, on: boolean) {
  if ((await requireRole(db, actorId, companyId)) === "employee") throw new AppError("forbidden", "Nur Leitung und Inhaber");
  if (!z.uuid().safeParse(id).success) throw new AppError("invalid", "Terminal ungültig");
  const r = await db.query("update terminals set pin_enabled=$3 where id=$1 and company_id=$2", [id, companyId, on]);
  if (r.rowCount !== 1) throw new AppError("not_found", "Terminal nicht gefunden");
}

export async function pinEnabled(db: Db, deviceToken: string | undefined): Promise<boolean> {
  if (!deviceToken || deviceToken.length > 64) return false;
  return (await db.query("select terminal_pin_enabled($1) as e", [sha(deviceToken)])).rows[0]?.e === true;
}

export type PinLogin = { result: "ok"; userId: string; companyId: string; terminalId: string; userName: string } | { result: "wrong" | "locked" | "off" };

/** Prüft die PIN am Tablet. Das ist die Anmeldung: Nur bei "ok" darf im Namen der Person gestempelt werden. */
export async function pinLogin(db: Db, deviceToken: string, pin: string): Promise<PinLogin> {
  if (!/^[0-9]{6}$/.test(pin)) return { result: "wrong" };
  const r = await db.query("select * from terminal_pin_login($1,$2)", [sha(deviceToken), pinHash(pin)]);
  const x = r.rows[0];
  if (!x) return { result: "off" };
  if (x.result !== "ok") return { result: x.result };
  return { result: "ok", userId: x.user_id, companyId: x.company_id, terminalId: x.terminal_id, userName: x.user_name };
}

/** So lange zählt eine zweite PIN-Eingabe derselben Person als versehentlich */
const DOUBLE_TAP_SECONDS = 5;

export type PinStamp = { userName: string; action: "start" | "stop"; at: Date };

/**
 * Stempeln per PIN am Tablet: PIN prüfen, dann mit Serverzeit ein- oder ausstempeln (wie beim QR-Code).
 * Wirft AppError("wrong" | "locked" | "off") bei falscher PIN, Sperre oder ausgeschaltetem PIN-Stempeln.
 */
export async function stampByPin(pool: Pool, deviceToken: string, pin: string, now = new Date()): Promise<PinStamp> {
  const l = await pinLogin(pool, deviceToken, pin);
  if (l.result !== "ok") {
    if (l.result === "locked") throw new AppError("locked", "Zu viele Fehlversuche. Das Terminal ist für PINs kurz gesperrt, bitte per QR-Code stempeln.");
    if (l.result === "off") throw new AppError("off", "PIN-Stempeln ist an diesem Terminal nicht eingeschaltet");
    throw new AppError("wrong", "PIN falsch");
  }
  const action = await asUser(pool, l.userId, async (c) => {
    await c.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [`stempel:${l.userId}`]);
    const running = await getRunning(c, l.userId);
    // Doppelt getippt oder doppelt gesendet: nicht sofort wieder ausstempeln, sondern die erste Buchung bestätigen
    const last = await c.query(
      `select ended_at from work_entries where user_id = $1 and company_id = $2 and deleted_at is null
         and greatest(started_at, ended_at) > $3::timestamptz - interval '${DOUBLE_TAP_SECONDS} seconds' order by started_at desc limit 1`,
      [l.userId, l.companyId, now.toISOString()],
    );
    if (last.rows[0]) return last.rows[0].ended_at ? ("stop" as const) : ("start" as const);
    if (running && running.companyId !== l.companyId) throw new AppError("invalid", "Sie sind gerade in einer anderen Firma eingestempelt");
    const deviceId = `terminal:${l.terminalId.slice(0, 8)}`;
    const res = await applyStampEvent(
      c, l.userId,
      running
        ? { type: "stop", entryId: running.id, at: now.toISOString(), offline: false, deviceId }
        : { type: "start", entryId: crypto.randomUUID(), at: now.toISOString(), companyId: l.companyId, offline: false, deviceId },
      now,
    );
    if (res.status !== "ok") throw new AppError("invalid", res.reason ?? "Das Stempeln hat nicht geklappt");
    return running ? ("stop" as const) : ("start" as const);
  });
  return { userName: l.userName, action, at: now };
}
