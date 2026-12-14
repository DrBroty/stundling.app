import type { Queryable } from "@/lib/db";

/** Prüft nur, ob die Datenbank antwortet. Gibt nie Fehlertexte oder Daten nach außen. */
export async function checkHealth(pool: Queryable): Promise<{ status: number; body: { ok: boolean } }> {
  try {
    await pool.query("select 1");
    return { status: 200, body: { ok: true } };
  } catch {
    return { status: 503, body: { ok: false } };
  }
}
