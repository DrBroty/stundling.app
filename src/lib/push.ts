import type { Pool, PoolClient } from "pg";
import { sendNotification, setVapidDetails } from "web-push";

type Db = Pool | PoolClient;

export const pushEnabled = () => !!(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);
export const vapidPublicKey = () => process.env.VAPID_PUBLIC_KEY ?? "";

/**
 * Push-Dienste der Browser (Chrome/Android, Firefox, Safari, Edge). Der Server schickt nur dorthin,
 * nie an beliebige Adressen, die jemand als „Gerät“ einträgt.
 */
const PUSH_HOSTS = /^(fcm\.googleapis\.com|android\.googleapis\.com|jmt17\.google\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*notify\.windows\.com)$/;
export function pushEndpointOk(endpoint: string): boolean {
  if (!URL.canParse(endpoint)) return false;
  const u = new URL(endpoint);
  return u.protocol === "https:" && !u.port && !u.username && !u.password && PUSH_HOSTS.test(u.hostname);
}

export type PushCategory = "plan" | "absence" | "reminder" | "staffing";
export type Message = { title: string; body: string; url: string; tag?: string };
type Target = { endpoint: string; p256dh: string; auth: string };

let configured = false;
function configure() {
  if (configured) return;
  setVapidDetails(process.env.VAPID_SUBJECT ?? "mailto:kontakt@stundling.app", process.env.VAPID_PUBLIC_KEY!, process.env.VAPID_PRIVATE_KEY!);
  configured = true;
}

export type Sender = (t: Target, payload: string) => Promise<void>;
const defaultSender: Sender = async (t, payload) => {
  if (!pushEndpointOk(t.endpoint)) throw Object.assign(new Error("Unbekannter Push-Dienst"), { statusCode: 410 }); // alter Eintrag: aufräumen
  configure();
  await sendNotification({ endpoint: t.endpoint, keys: { p256dh: t.p256dh, auth: t.auth } }, payload, { TTL: 3600 });
};

/** Verschickt an alle Geräte; tote Geräte (404/410) werden entfernt. Fehler brechen nie die aufrufende Aktion ab. */
export async function deliver(db: Db, targets: Target[], msg: Message, send: Sender = defaultSender): Promise<number> {
  const dead: string[] = [];
  let ok = 0;
  await Promise.all(targets.map(async (t) => {
    try { await send(t, JSON.stringify(msg)); ok++; }
    catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) dead.push(t.endpoint); else console.error("Push fehlgeschlagen", code ?? e);
    }
  }));
  if (dead.length) await db.query("select push_drop($1)", [dead]).catch(() => {});
  return ok;
}

/** Mitteilung an Mitglieder einer Firma (Aufrufer muss selbst Mitglied sein). */
export async function notify(db: Db, companyId: string, userIds: string[], category: PushCategory, msg: Message, send?: Sender): Promise<number> {
  if ((!send && !pushEnabled()) || userIds.length === 0) return 0;
  try {
    const r = await db.query("select endpoint, p256dh, auth from push_targets($1,$2,$3)", [companyId, [...new Set(userIds)], category]);
    return await deliver(db, r.rows, msg, send);
  } catch (e) {
    console.error("Push", e);
    return 0;
  }
}

/** Erinnerungen „Stempeln vergessen“ (läuft regelmäßig im Server, siehe instrumentation.ts). */
export async function sendReminders(pool: Pool, send?: Sender): Promise<number> {
  if (!send && !pushEnabled()) return 0;
  const r = await pool.query("select user_id, shift_id, starts_at, endpoint, p256dh, auth from push_claim_reminders()");
  let n = 0;
  for (const row of r.rows) {
    const t = new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit" }).format(row.starts_at);
    n += await deliver(pool, [row], { title: "Stempeln vergessen?", body: `Ihre Schicht hat um ${t} Uhr begonnen. Jetzt einstempeln.`, url: "/app/zeit", tag: `reminder-${row.shift_id}` }, send);
  }
  return n;
}
