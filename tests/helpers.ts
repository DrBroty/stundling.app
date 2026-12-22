import { randomBytes } from "node:crypto";
import { Pool } from "pg";
import { migrate } from "../src/lib/migrate";
import { registerOwner, createInvitation, acceptInvitationNewUser } from "../src/lib/service";
import { asUser } from "../src/lib/db";
import type { Role } from "../src/lib/roles";

// Zufälliger Testschlüssel je Lauf (nie ein fester Schlüssel im Code).
process.env.DATA_KEY ??= randomBytes(32).toString("base64");

const base = process.env.TEST_DB_BASE ?? "postgres://stundling:stundling@localhost:5432";
const dbName = process.env.TEST_DB_NAME ?? "stundling_test";

/** Eigentümer-Verbindung: nur für Aufbau und Aufräumen (umgeht RLS). */
export const admin = new Pool({ connectionString: process.env.TEST_DATABASE_MIGRATE_URL ?? `${base}/${dbName}` });
/** App-Verbindung: wie in Produktion, mit RLS. */
export const appUrl =
  process.env.TEST_DATABASE_URL ?? `postgres://stundling_app:app_pw@${new URL(base).host}/${dbName}`;
export const app = new Pool({ connectionString: appUrl });

export async function setupDb() {
  await migrate(admin);
  await admin.query(`alter role stundling_app login password 'app_pw'`);
}

export async function resetDb() {
  await admin.query(
    "truncate former_members, users, sessions, passkeys, webauthn_challenges, companies, memberships, invitations, work_entries, work_audit, member_settings, member_pay, company_pay, balance_bookings, company_policy, member_pins, shift_swaps, month_approvals, month_signatures, locations, shift_templates, shifts, stamp_sync, push_log, terminals restart identity cascade",
  );
}

export async function closeDb() {
  // await app.end();
  // await admin.end();
}

export const PW = randomBytes(12).toString("hex");
let n = 0;

export async function makeCompany(name: string, ownerEmail = `owner${++n}@${name.toLowerCase()}.test`) {
  const r = await registerOwner(app, { email: ownerEmail, name: `Inhaber ${name}`, password: PW, companyName: name });
  return { ...r, ownerEmail };
}

/** Lädt eine Person ein und nimmt die Einladung als neue Person an. */
export async function addMember(ownerId: string, companyId: string, role: Exclude<Role, "owner">, email?: string) {
  const mail = email ?? `m${++n}@x.test`;
  const { token } = await asUser(app, ownerId, (c) => createInvitation(c, ownerId, companyId, { email: mail, role }));
  const r = await acceptInvitationNewUser(app, token, { name: `Person ${n}`, password: PW });
  return { ...r, email: mail };
}
