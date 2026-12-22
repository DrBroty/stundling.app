import { redirect } from "next/navigation";
import type { PoolClient } from "pg";
import { asUser, getPool } from "./db";
import { assertOpen, companyOpen } from "./billing";
import { getMemberships, type Membership } from "./service";
import { billingEnabled } from "./stripe";

/**
 * Wie asUser, aber nur wenn die Firma nicht wegen des Abos pausiert ist. Für jede Aktion, die Firmendaten ändert.
 * Bewusst ohne Sperre bleiben: Abo, eigene Daten herunterladen, Zeitnachweise exportieren, Uhr beenden,
 * Mitglied entfernen, Firma übergeben, verlassen oder löschen, Konto.
 */
export function inCompany<T>(
  userId: string,
  company: string | ((c: PoolClient) => Promise<string | null>),
  fn: (c: PoolClient) => Promise<T>,
): Promise<T> {
  return asUser(getPool(), userId, async (c) => {
    if (billingEnabled()) {
      const id = typeof company === "string" ? company : await company(c);
      if (id && UUID.test(id)) await assertOpen(c, id);
    }
    return fn(c);
  });
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Firma eines Eintrags, wenn das Formular nur dessen ID kennt */
export const companyOf = (table: "work_entries" | "shifts" | "shift_swaps", id: string) => async (c: PoolClient): Promise<string | null> =>
  UUID.test(id) ? ((await c.query(`select company_id from ${table} where id = $1`, [id])).rows[0]?.company_id ?? null) : null;

/**
 * Welche Firma zeigt die Seite? Die gewünschte, sonst die erste nutzbare.
 * Ist sie wegen des Abos pausiert, geht es zur Abo-Seite.
 */
export async function pickCompany(c: PoolClient, userId: string, firma?: string): Promise<{ memberships: Membership[]; current: Membership | undefined }> {
  const memberships = await getMemberships(c, userId);
  const wanted = memberships.find((m) => m.companyId === firma);
  if (!billingEnabled()) return { memberships, current: wanted ?? memberships[0] };
  for (const m of wanted ? [wanted] : memberships) if (await companyOpen(c, m.companyId)) return { memberships, current: m };
  if (memberships[0]) redirect(`/abo?firma=${(wanted ?? memberships[0]).companyId}`);
  return { memberships, current: undefined };
}

/** Für Seiten, deren Firma aus dem Eintrag kommt (Schicht, Zeiteintrag) */
export async function requireOpen(c: PoolClient, companyId: string) {
  if (!(await companyOpen(c, companyId))) redirect(`/abo?firma=${companyId}`);
}
