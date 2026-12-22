import type { Pool, PoolClient } from "pg";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { EXTRA_DAYS } from "./holidays";
import { checkPassword } from "./account";
import { customerOf, endBilling } from "./billing";
import { AppError, firstError, requireRole } from "./service";

type Db = Pool | PoolClient;

export const STATES: Record<string, string> = {
  BW: "Baden-Württemberg", BY: "Bayern", BE: "Berlin", BB: "Brandenburg", HB: "Bremen", HH: "Hamburg", HE: "Hessen",
  MV: "Mecklenburg-Vorpommern", NI: "Niedersachsen", NW: "Nordrhein-Westfalen", RP: "Rheinland-Pfalz", SL: "Saarland",
  SN: "Sachsen", ST: "Sachsen-Anhalt", SH: "Schleswig-Holstein", TH: "Thüringen",
};

export type Company = { id: string; name: string; street: string; zip: string; city: string; phone: string; state: string };

const nameSchema = z.string().trim().min(1, "Firmenname fehlt").max(120, "Firmenname ist zu lang");
const companySchema = z.object({
  name: nameSchema,
  street: z.string().trim().max(120, "Straße ist zu lang"),
  zip: z.string().trim().max(10, "PLZ ist zu lang"),
  city: z.string().trim().max(80, "Ort ist zu lang"),
  phone: z.string().trim().max(40, "Telefon ist zu lang"),
  state: z.string().refine((s) => s === "" || s in STATES, "Bundesland ungültig"),
});

export async function getCompany(db: Db, companyId: string): Promise<Company | null> {
  const r = await db.query("select id, name, street, zip, city, phone, state from companies where id=$1", [companyId]);
  return r.rows[0] ?? null;
}

/** Nur der Inhaber ändert Firmendaten. */
export async function updateCompany(db: Db, actorId: string, companyId: string, input: Omit<Company, "id">) {
  const p = companySchema.safeParse(input);
  if (!p.success) throw new AppError("invalid", firstError(p.error));
  if ((await requireRole(db, actorId, companyId)) !== "owner") throw new AppError("forbidden", "Nur der Inhaber darf die Firmendaten ändern");
  await db.query(
    "update companies set name=$2, street=$3, zip=$4, city=$5, phone=$6, state=$7 where id=$1",
    [companyId, p.data.name, p.data.street, p.data.zip, p.data.city, p.data.phone, p.data.state],
  );
}

/** Weitere Firma für eine schon angemeldete Person; sie wird Inhaber. */
export async function createCompany(db: Db, userId: string, nameRaw: string): Promise<string> {
  const n = nameSchema.safeParse(nameRaw);
  if (!n.success) throw new AppError("invalid", firstError(n.error));
  const id = randomUUID();
  await db.query("insert into companies(id,name) values ($1,$2)", [id, n.data]);
  await db.query("insert into memberships(company_id,user_id,role) values ($1,$2,'owner')", [id, userId]);
  return id;
}

/** Inhaberschaft übergeben: die Zielperson wird Inhaber, der bisherige Inhaber wird Leitung. */
export async function transferOwnership(db: Db, actorId: string, companyId: string, targetId: string) {
  if ((await requireRole(db, actorId, companyId)) !== "owner") throw new AppError("forbidden", "Nur der Inhaber darf die Firma übergeben");
  if (actorId === targetId) throw new AppError("invalid", "Bitte eine andere Person wählen");
  const t = await db.query("select 1 from memberships where company_id=$1 and user_id=$2", [companyId, targetId]);
  if (!t.rows[0]) throw new AppError("not_found", "Mitglied nicht gefunden");
  await db.query("update memberships set role='owner' where company_id=$1 and user_id=$2", [companyId, targetId]);
  await db.query("update memberships set role='manager' where company_id=$1 and user_id=$2", [companyId, actorId]);
}

/** Firma samt allen Daten löschen. Nur Inhaber, mit Passwort und dem Firmennamen als Bestätigung. */
export async function deleteCompany(db: Db, actorId: string, companyId: string, password: string, nameConfirm: string) {
  if ((await requireRole(db, actorId, companyId)) !== "owner") throw new AppError("forbidden", "Nur der Inhaber darf die Firma löschen");
  const c = await getCompany(db, companyId);
  if (!c || c.name.trim().toLowerCase() !== nameConfirm.trim().toLowerCase())
    throw new AppError("name_mismatch", "Der Firmenname stimmt nicht überein");
  await checkPassword(db, actorId, password);
  const customer = await customerOf(db, companyId);
  const r = await db.query("delete from companies where id=$1", [companyId]);
  if (r.rowCount !== 1) throw new AppError("forbidden", "Löschen nicht möglich");
  await endBilling(customer);
}

// ---------- Standorte (mit Adresse) ----------

export type LocationInfo = { id: string; name: string; address: string; state: string };

export async function listLocationInfos(db: Db, companyId: string): Promise<LocationInfo[]> {
  const r = await db.query("select id, name, address, state from locations where company_id=$1 order by lower(name)", [companyId]);
  return r.rows;
}

const locSchema = z.object({
  name: z.string().trim().min(1, "Name fehlt").max(80, "Name ist zu lang"),
  address: z.string().trim().max(200, "Adresse ist zu lang"),
  state: z.string().refine((s) => s === "" || s in STATES, "Bundesland ungültig").default(""),
});

async function requireLead(db: Db, actorId: string, companyId: string) {
  const role = await requireRole(db, actorId, companyId);
  if (role === "employee") throw new AppError("forbidden", "Nur Leitung und Inhaber");
}

function mapDup(e: unknown): never {
  if ((e as { code?: string }).code === "23505") throw new AppError("invalid", "Diesen Standort gibt es schon");
  throw e;
}

export async function addLocation(db: Db, actorId: string, companyId: string, input: { name: string; address: string; state?: string }) {
  await requireLead(db, actorId, companyId);
  const p = locSchema.safeParse(input);
  if (!p.success) throw new AppError("invalid", firstError(p.error));
  await db.query("insert into locations(company_id,name,address,state) values ($1,$2,$3,$4)", [companyId, p.data.name, p.data.address, p.data.state]).catch(mapDup);
}

export async function updateLocation(db: Db, actorId: string, companyId: string, id: string, input: { name: string; address: string; state?: string }) {
  await requireLead(db, actorId, companyId);
  const p = locSchema.safeParse(input);
  if (!p.success) throw new AppError("invalid", firstError(p.error));
  if (!z.uuid().safeParse(id).success) throw new AppError("invalid", "Standort ungültig");
  const r = await db.query("update locations set name=$3, address=$4, state=$5 where id=$1 and company_id=$2", [id, companyId, p.data.name, p.data.address, p.data.state]).catch(mapDup);
  if (r.rowCount !== 1) throw new AppError("not_found", "Standort nicht gefunden");
}

// ---------- Feiertage: Zusatztage wählen ----------

export async function listHolidayOptions(db: Db, companyId: string): Promise<Set<string>> {
  const r = await db.query("select key from holiday_options where company_id=$1 and enabled", [companyId]);
  return new Set(r.rows.map((x) => x.key as string));
}

export async function setHolidayOptions(db: Db, actorId: string, companyId: string, keys: string[]) {
  await requireLead(db, actorId, companyId);
  const valid = new Set(EXTRA_DAYS.map((d) => d.key));
  if (keys.some((k) => !valid.has(k))) throw new AppError("invalid", "Unbekannter Tag");
  await db.query("delete from holiday_options where company_id=$1", [companyId]);
  for (const k of new Set(keys)) await db.query("insert into holiday_options(company_id,key,enabled) values ($1,$2,true)", [companyId, k]);
}
