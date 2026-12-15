// Läuft einmal beim Start des Servers: Erinnerungen „Stempeln vergessen“ jede Minute prüfen (nur mit VAPID-Schlüsseln).
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || !process.env.VAPID_PRIVATE_KEY || !process.env.DATABASE_URL) return;
  const { getPool } = await import("./lib/db");
  const { sendReminders } = await import("./lib/push");
  setInterval(() => { sendReminders(getPool()).catch((e) => console.error("Erinnerungen", e)); }, 60_000).unref();
}
