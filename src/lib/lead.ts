import type { PoolClient } from "pg";
import { pickCompany } from "./access";
import { canSeeMembers } from "./roles";

/** Aktuelle Firma der Person und ob sie Leitung/Inhaber ist (für Einstellungsseiten). */
export async function leadOf(c: PoolClient, userId: string, firma?: string) {
  const { current } = await pickCompany(c, userId, firma);
  return current && canSeeMembers(current.role) ? current : null;
}
