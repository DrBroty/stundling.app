/**
 * Beim Serverstart:
 * - ohne gültigen DATA_KEY startet die App nicht (nie still im Klartext weiterlaufen)
 * - mit VAPID-Schlüsseln: Erinnerungen „Stempeln vergessen“ jede Minute prüfen
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  const { assertDataKey } = await import("./lib/datacrypt");
  assertDataKey();
  if (process.env.VAPID_PRIVATE_KEY && process.env.DATABASE_URL) {
    const { getPool } = await import("./lib/db");
    const { sendReminders } = await import("./lib/push");
    setInterval(() => { sendReminders(getPool()).catch((e) => console.error("Erinnerungen", e)); }, 60_000).unref();
  }
}
