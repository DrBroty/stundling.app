import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { decryptField, encryptField, versionOf, currentVersion } from "./datacrypt";

type Db = Pool | PoolClient;

/** Verschlüsselte Personendaten (Adresse, Telefon, Geburtstag) einer Person. */
export type Pii = { street: string; zip: string; city: string; phone: string; birthday: string | null };

const aadUser = (id: string) => `users.pii:${id}`;

export function sealPii(userId: string, p: Pii): string {
  return encryptField(JSON.stringify({ street: p.street, zip: p.zip, city: p.city, phone: p.phone, birthday: p.birthday }), aadUser(userId));
}

type PiiRow = { id?: string; pii_enc: string | null; street: string; zip: string; city: string; phone: string; birthday: string | null };

/** Entschlüsselt, sonst (Altbestand vor dem Verschlüsseln) die Klartext-Spalten. */
export function openPii(userId: string, r: PiiRow): Pii {
  if (r.pii_enc) {
    const o = JSON.parse(decryptField(r.pii_enc, aadUser(userId))) as Partial<Pii>;
    return { street: o.street ?? "", zip: o.zip ?? "", city: o.city ?? "", phone: o.phone ?? "", birthday: o.birthday ?? null };
  }
  return { street: r.street, zip: r.zip, city: r.city, phone: r.phone, birthday: r.birthday };
}

/** Spalten für `select`: `pii_enc` plus Klartext-Rückfall, Geburtstag als Text. */
export const PII_COLS = "u.pii_enc, u.street, u.zip, u.city, u.phone, u.birthday::text as birthday";

export async function loadPii(db: Db, userId: string): Promise<Pii | null> {
  const r = await db.query(
    "select pii_enc, street, zip, city, phone, birthday::text as birthday from users where id=$1",
    [userId],
  );
  return r.rows[0] ? openPii(userId, r.rows[0]) : null;
}

/** Schreibt die Personendaten verschlüsselt und leert die Klartext-Spalten. */
export async function savePii(db: Db, userId: string, p: Pii) {
  await db.query(
    "update users set pii_enc=$2, street='', zip='', city='', phone='', birthday=null where id=$1",
    [userId, sealPii(userId, p)],
  );
}

/** Krankmeldung: Notiz und Attest-Hinweis. */
export type Med = { note: string; attest: "keiner" | "nachgereicht" | "liegt_vor" };
const medAad = (id: string) => `absences.med:${id}`;
export const sealMed = (id: string, m: Med) => encryptField(JSON.stringify(m), medAad(id));
export function openMed(id: string, r: { med_enc: string | null; note: string; attest: string }): Med {
  if (r.med_enc) return JSON.parse(decryptField(r.med_enc, medAad(id))) as Med;
  return { note: r.note, attest: r.attest as Med["attest"] };
}
export const newId = () => randomUUID();

/**
 * Verschlüsselt Bestandsdaten (Klartext in den alten Spalten) und wiederholt sich gefahrlos:
 * Klartext, der noch da ist, ist immer neuer als `*_enc` (die neue Version leert ihn beim Schreiben).
 * Rotation: Werte mit älterer Schlüssel-Version werden mit dem aktuellen Schlüssel neu verschlüsselt.
 * Läuft mit der Eigentümer-Verbindung (umgeht RLS), in einer Transaktion.
 */
export async function encryptExisting(pool: Pool): Promise<{ users: number; absences: number }> {
  const c = await pool.connect();
  try {
    await c.query("begin");
    let users = 0, absences = 0;
    const u = await c.query(
      `select id, pii_enc, street, zip, city, phone, birthday::text as birthday from users
       where street <> '' or zip <> '' or city <> '' or phone <> '' or birthday is not null or pii_enc is not null`,
    );
    for (const r of u.rows) {
      const plain = r.street !== "" || r.zip !== "" || r.city !== "" || r.phone !== "" || r.birthday !== null;
      const old = r.pii_enc && !plain && versionOf(r.pii_enc) === currentVersion();
      if (old) continue;
      const data = plain ? { street: r.street, zip: r.zip, city: r.city, phone: r.phone, birthday: r.birthday } : openPii(r.id, r);
      await c.query(
        "update users set pii_enc=$2, street='', zip='', city='', phone='', birthday=null where id=$1",
        [r.id, sealPii(r.id, data)],
      );
      users++;
    }
    const a = await c.query(
      `select id, med_enc, note, attest from absences where type='krank' and (note <> '' or attest <> 'keiner' or med_enc is not null)`,
    );
    for (const r of a.rows) {
      const plain = r.note !== "" || r.attest !== "keiner";
      if (r.med_enc && !plain && versionOf(r.med_enc) === currentVersion()) continue;
      const med = plain ? { note: r.note, attest: r.attest } : openMed(r.id, r);
      await c.query("update absences set med_enc=$2, note='', attest='keiner' where id=$1", [r.id, sealMed(r.id, med)]);
      absences++;
    }
    await c.query("commit");
    return { users, absences };
  } catch (e) {
    await c.query("rollback").catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}
