import { createHash, randomBytes } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import { AppError, firstError, requireRole } from "./service";
import { applyStampEvent, getRunning } from "./worktime";

type Db = Pool | PoolClient;

/** Gültigkeit eines QR-Codes in Sekunden (sichtbarer Timer am Tablet) */
export const CODE_TTL_SECONDS = 120;
/** Gültigkeit des Koppel-Links */
export const PAIR_TTL_MINUTES = 30;
export const DEVICE_COOKIE = "stundling_terminal";

export const sha = (s: string) => createHash("sha256").update(s).digest("hex");
export const newSecret = () => randomBytes(24).toString("base64url");

export type GeoMode = "off" | "hinweis" | "pflicht";
export type Terminal = { id: string; name: string; locationId: string | null; lastSeenAt: Date | null; revoked: boolean; pairing: boolean; pinEnabled: boolean; geoMode: GeoMode; geoSet: boolean; geoRadius: number };

export async function listTerminals(db: Db, companyId: string): Promise<Terminal[]> {
  const r = await db.query(
    "select id, name, location_id, last_seen_at, revoked_at, pair_expires_at, geo_mode, pin_enabled, geo_lat is not null as geo_set, geo_radius_m from terminals where company_id=$1 order by lower(name)",
    [companyId],
  );
  return r.rows.map((x) => ({
    id: x.id, name: x.name, locationId: x.location_id, lastSeenAt: x.last_seen_at, revoked: !!x.revoked_at,
    pairing: !!x.pair_expires_at && x.pair_expires_at > new Date(),
    pinEnabled: x.pin_enabled, geoMode: x.geo_mode, geoSet: x.geo_set, geoRadius: x.geo_radius_m,
  }));
}

const createSchema = z.object({
  name: z.string().trim().min(1, "Name fehlt").max(60, "Name ist zu lang"),
  locationId: z.union([z.uuid(), z.literal(""), z.null()]).transform((v) => v || null),
});

async function requireLead(db: Db, actorId: string, companyId: string) {
  if ((await requireRole(db, actorId, companyId)) === "employee") throw new AppError("forbidden", "Nur Leitung und Inhaber");
}

/** Legt ein Terminal an und gibt den Koppel-Schlüssel zurück (nur jetzt sichtbar). */
export async function createTerminal(db: Db, actorId: string, companyId: string, input: { name: string; locationId: string | null }): Promise<string> {
  await requireLead(db, actorId, companyId);
  const p = createSchema.safeParse(input);
  if (!p.success) throw new AppError("invalid", firstError(p.error));
  const token = newSecret();
  await db.query("savepoint t");
  try {
    await db.query(
      "insert into terminals(company_id, location_id, name, pair_hash, pair_expires_at) values ($1,$2,$3,$4, now() + make_interval(mins => $5))",
      [companyId, p.data.locationId, p.data.name, sha(token), PAIR_TTL_MINUTES],
    );
  } catch (e) {
    await db.query("rollback to savepoint t");
    const code = (e as { code?: string }).code;
    if (code === "23505") throw new AppError("invalid", "Ein Terminal mit diesem Namen gibt es schon");
    if (code === "23514") throw new AppError("invalid", "Standort gehört nicht zur Firma");
    throw e;
  }
  return token;
}

/** Neuer Koppel-Link (z. B. für ein Tablet, das neu eingerichtet wird). Das bisherige Gerät bleibt gültig, bis das neue koppelt. */
export async function newPairing(db: Db, actorId: string, companyId: string, id: string): Promise<string> {
  await requireLead(db, actorId, companyId);
  if (!z.uuid().safeParse(id).success) throw new AppError("invalid", "Terminal ungültig");
  const token = newSecret();
  const r = await db.query(
    "update terminals set pair_hash=$3, pair_expires_at = now() + make_interval(mins => $4) where id=$1 and company_id=$2 and revoked_at is null",
    [id, companyId, sha(token), PAIR_TTL_MINUTES],
  );
  if (r.rowCount !== 1) throw new AppError("not_found", "Terminal nicht gefunden");
  return token;
}

export async function revokeTerminal(db: Db, actorId: string, companyId: string, id: string) {
  await requireLead(db, actorId, companyId);
  if (!z.uuid().safeParse(id).success) throw new AppError("invalid", "Terminal ungültig");
  await db.query("update terminals set revoked_at = now(), pair_hash = null, pair_expires_at = null where id=$1 and company_id=$2", [id, companyId]);
}

/** Standort-Prüfung einstellen. Die Position (Breite/Länge) stammt vom Gerät der Leitung am Ort des Terminals. */
export async function saveTerminalGeo(
  db: Db, actorId: string, companyId: string, id: string,
  input: { mode: GeoMode; lat: number | null; lng: number | null; radius: number },
) {
  await requireLead(db, actorId, companyId);
  if (!z.uuid().safeParse(id).success) throw new AppError("invalid", "Terminal ungültig");
  if (!["off", "hinweis", "pflicht"].includes(input.mode)) throw new AppError("invalid", "Modus ungültig");
  if (!(Number.isInteger(input.radius) && input.radius >= 20 && input.radius <= 2000)) throw new AppError("invalid", "Radius: 20 bis 2000 Meter");
  const hasPos = input.lat !== null && input.lng !== null;
  if (hasPos && !(Math.abs(input.lat!) <= 90 && Math.abs(input.lng!) <= 180)) throw new AppError("invalid", "Position ungültig");
  // Ohne neue Position bleibt die bisherige erhalten
  const r = await db.query(
    `update terminals set geo_mode=$3, geo_radius_m=$4, geo_lat = case when $7 then $5 else geo_lat end, geo_lng = case when $7 then $6 else geo_lng end
     where id=$1 and company_id=$2 returning geo_lat is not null as has_pos`,
    [id, companyId, input.mode, input.radius, input.lat, input.lng, hasPos],
  ).catch((e) => {
    if ((e as { code?: string }).code === "23514") throw new AppError("invalid", "Für Hinweis oder Pflicht fehlt die Position des Terminals");
    throw e;
  });
  if (r.rowCount !== 1) throw new AppError("not_found", "Terminal nicht gefunden");
}

export async function deleteTerminal(db: Db, actorId: string, companyId: string, id: string) {
  await requireLead(db, actorId, companyId);
  if (!z.uuid().safeParse(id).success) throw new AppError("invalid", "Terminal ungültig");
  await db.query("delete from terminals where id=$1 and company_id=$2", [id, companyId]);
}

// ---------- Tablet ----------

/** Koppelt das Tablet. Gibt den Geräteschlüssel zurück (als Cookie speichern) oder null. */
export async function pairDevice(db: Db, pairToken: string): Promise<{ deviceToken: string; name: string } | null> {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(pairToken)) return null;
  const deviceToken = newSecret();
  const r = await db.query("select * from terminal_pair($1,$2)", [sha(pairToken), sha(deviceToken)]);
  return r.rows[0] ? { deviceToken, name: r.rows[0].name } : null;
}

export async function terminalByDevice(db: Db, deviceToken: string | undefined): Promise<{ id: string; name: string; companyName: string } | null> {
  if (!deviceToken || deviceToken.length > 64) return null;
  const r = await db.query("select * from terminal_by_device($1)", [sha(deviceToken)]);
  const x = r.rows[0];
  return x ? { id: x.id, name: x.name, companyName: x.company_name } : null;
}

/** Neuer QR-Code für das Tablet. */
export async function newCode(db: Db, deviceToken: string): Promise<{ code: string; expiresAt: Date } | null> {
  const code = newSecret();
  const r = await db.query("select terminal_new_code($1,$2,$3) as exp", [sha(deviceToken), sha(code), CODE_TTL_SECONDS]);
  const exp = r.rows[0]?.exp as Date | null;
  return exp ? { code, expiresAt: exp } : null;
}

export type CodeStatus = { state: "open" | "used" | "expired"; userName?: string; action?: "start" | "stop"; at?: Date };

export async function codeStatus(db: Db, deviceToken: string, code: string): Promise<CodeStatus> {
  const r = await db.query("select * from terminal_code_status($1,$2)", [sha(deviceToken), sha(code)]);
  const x = r.rows[0];
  if (!x) return { state: "expired" };
  return { state: x.state, userName: x.user_name ?? undefined, action: x.action ?? undefined, at: x.at ?? undefined };
}

// ---------- Handy ----------

export type Peek = { companyId: string; companyName: string; terminalName: string; state: "open" | "used" | "expired"; member: boolean; running: boolean; geoMode: GeoMode };

export async function peekCode(c: Db, userId: string, code: string): Promise<Peek | null> {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(code)) return null;
  const r = await c.query("select * from terminal_peek($1)", [sha(code)]);
  const x = r.rows[0];
  if (!x) return null;
  const running = await getRunning(c as PoolClient, userId);
  const mode = (await c.query("select terminal_geo_mode($1) as m", [sha(code)])).rows[0]?.m as GeoMode | null;
  return {
    companyId: x.company_id, companyName: x.company_name, terminalName: x.terminal_name, state: x.state, member: x.member,
    running: !!running && running.companyId === x.company_id, geoMode: mode ?? "off",
  };
}

/** `geo`: "inside", "outside", "unknown" oder "off" (keine Prüfung) */
export type StampResultMsg = { action: "start" | "stop"; company: string; geo: string };
export type Position = { lat: number; lng: number; accuracy: number | null };

/**
 * Löst den Code ein und stempelt mit Serverzeit: läuft ein Eintrag, wird ausgestempelt, sonst eingestempelt.
 * Muss in `asUser` laufen; bei einem Fehler nimmt die Transaktion den Code wieder zurück.
 */
export async function redeemAndStamp(c: PoolClient, userId: string, code: string, now = new Date(), pos: Position | null = null): Promise<StampResultMsg> {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(code)) throw new AppError("invalid", "Code ungültig");
  const running = await getRunning(c, userId);
  const action: "start" | "stop" = running ? "stop" : "start";
  const r = await c.query("select * from terminal_redeem_geo($1,$2,$3,$4,$5)", [sha(code), action, pos?.lat ?? null, pos?.lng ?? null, pos?.accuracy ?? null]);
  const x = r.rows[0];
  if (!x || x.result === "unknown") throw new AppError("not_found", "Dieser Code ist unbekannt");
  if (x.result === "expired") throw new AppError("expired", "Der Code ist abgelaufen. Bitte den neuen Code am Tablet scannen.");
  if (x.result === "used") throw new AppError("used", "Der Code wurde schon benutzt. Bitte den neuen Code am Tablet scannen.");
  if (x.result === "outside") throw new AppError("outside", "Sie sind nicht am Standort des Terminals. Bitte vor Ort scannen.");
  if (x.result === "no_position") throw new AppError("no_position", "Ihr Standort konnte nicht bestimmt werden. Bitte Standortfreigabe erlauben und erneut versuchen.");
  if (x.result === "not_member") throw new AppError("forbidden", "Sie gehören nicht zu dieser Firma");
  const companyId = x.company_id as string;
  if (running && running.companyId !== companyId) throw new AppError("invalid", "Sie sind gerade in einer anderen Firma eingestempelt");
  const deviceId = `terminal:${String(x.terminal_id).slice(0, 8)}`;
  const res = await applyStampEvent(
    c, userId,
    action === "start"
      ? { type: "start", entryId: crypto.randomUUID(), at: now.toISOString(), companyId, offline: false, deviceId }
      : { type: "stop", entryId: running!.id, at: now.toISOString(), offline: false, deviceId },
    now,
  );
  if (res.status !== "ok") throw new AppError("invalid", res.reason ?? "Das Stempeln hat nicht geklappt");
  // Hinweis-Modus: Eintrag bekommt eine Notiz, wenn die Person nicht am Terminal war (Leitung sieht sie in Monat und Export)
  const geo = String(x.geo);
  if (geo === "outside" || geo === "unknown") {
    const entryId = action === "start" ? undefined : running!.id;
    const note = geo === "outside" ? "Stempeluhr: außerhalb des Standorts" : "Stempeluhr: Standort nicht geprüft";
    await c.query(
      `update work_entries set note = left(concat_ws(' · ', nullif(note, ''), $3::text), 500), updated_at = now()
       where user_id = $1 and deleted_at is null and ($2::uuid is null and ended_at is null or id = $2)`,
      [userId, entryId ?? null, note],
    );
  }
  const name = (await c.query("select name from companies where id=$1", [companyId])).rows[0]?.name as string;
  return { action, company: name, geo };
}
