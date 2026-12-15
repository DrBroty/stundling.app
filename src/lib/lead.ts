import type { Pool, PoolClient } from "pg";
import { canSeeMembers } from "./roles";
import { getMemberships } from "./service";

/** Aktuelle Firma der Person und ob sie Leitung/Inhaber ist (für Einstellungsseiten). */
export async function leadOf(c: Pool | PoolClient, userId: string, firma?: string) {
  const ms = await getMemberships(c, userId);
  const current = ms.find((m) => m.companyId === firma) ?? ms[0];
  return current && canSeeMembers(current.role) ? current : null;
}
