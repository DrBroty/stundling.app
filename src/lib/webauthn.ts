import type { Pool, PoolClient } from "pg";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from "@simplewebauthn/server";
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from "@simplewebauthn/server";
import { AppError } from "./service";
import { asUser } from "./db";

type Db = Pool | PoolClient;

export function rpConfig() {
  const url = new URL(process.env.APP_URL ?? "http://localhost:3000");
  return { rpID: url.hostname, origin: url.origin, rpName: "Stundling" };
}

async function storeChallenge(db: Db, challenge: string, purpose: "register" | "login", userId: string | null) {
  await db.query("delete from webauthn_challenges where expires_at < now()");
  const r = await db.query(
    `insert into webauthn_challenges(challenge,purpose,user_id,expires_at)
     values ($1,$2,$3, now() + interval '5 minutes') returning id`,
    [challenge, purpose, userId],
  );
  return r.rows[0].id as string;
}

/** Challenge holen und sofort löschen (einmalig verwendbar). */
async function takeChallenge(db: Db, id: string, purpose: "register" | "login", userId: string | null) {
  const r = await db.query(
    `delete from webauthn_challenges where id=$1 and purpose=$2 and expires_at > now()
       and user_id is not distinct from $3 returning challenge`,
    [id, purpose, userId],
  );
  if (!r.rows[0]) throw new AppError("challenge", "Anfrage abgelaufen. Bitte erneut versuchen.");
  return r.rows[0].challenge as string;
}

export async function passkeyRegistrationOptions(db: Db, user: { id: string; email: string; name: string }) {
  const { rpID, rpName } = rpConfig();
  const existing = await db.query("select id, transports from passkeys where user_id=$1", [user.id]);
  const options = await generateRegistrationOptions({
    rpName,
    rpID,
    userName: user.email,
    userDisplayName: user.name,
    userID: new TextEncoder().encode(user.id),
    attestationType: "none",
    excludeCredentials: existing.rows.map((r) => ({ id: r.id, transports: r.transports })),
    authenticatorSelection: { residentKey: "required", userVerification: "preferred" },
  });
  const challengeId = await storeChallenge(db, options.challenge, "register", user.id);
  return { options, challengeId };
}

export async function passkeyRegistrationVerify(
  db: Db,
  userId: string,
  challengeId: string,
  response: RegistrationResponseJSON,
  label?: string,
) {
  const { rpID, origin } = rpConfig();
  const expectedChallenge = await takeChallenge(db, challengeId, "register", userId);
  const v = await verifyRegistrationResponse({
    response,
    expectedChallenge,
    expectedOrigin: origin,
    expectedRPID: rpID,
    requireUserVerification: false,
  }).catch(() => null);
  if (!v?.verified) throw new AppError("passkey", "Passkey konnte nicht bestätigt werden");
  const c = v.registrationInfo.credential;
  await db.query(
    "insert into passkeys(id,user_id,public_key,counter,transports,label) values ($1,$2,$3,$4,$5,$6)",
    [c.id, userId, Buffer.from(c.publicKey), c.counter, c.transports ?? [], (label ?? "Passkey").slice(0, 60)],
  );
}

export async function passkeyLoginOptions(db: Db) {
  const { rpID } = rpConfig();
  const options = await generateAuthenticationOptions({ rpID, userVerification: "preferred" });
  const challengeId = await storeChallenge(db, options.challenge, "login", null);
  return { options, challengeId };
}

export async function passkeyLoginVerify(db: Pool, challengeId: string, response: AuthenticationResponseJSON): Promise<string> {
  const { rpID, origin } = rpConfig();
  const expectedChallenge = await takeChallenge(db, challengeId, "login", null);
  const r = await db.query("select user_id, public_key, counter, transports from auth_passkey($1)", [response.id]);
  const row = r.rows[0];
  if (!row) throw new AppError("passkey", "Passkey nicht bekannt");
  const v = await verifyAuthenticationResponse({
    response,
    expectedChallenge,
    expectedOrigin: origin,
    expectedRPID: rpID,
    requireUserVerification: false,
    credential: {
      id: response.id,
      publicKey: new Uint8Array(row.public_key),
      counter: Number(row.counter),
      transports: row.transports,
    },
  }).catch(() => null);
  if (!v?.verified) throw new AppError("passkey", "Anmeldung mit Passkey fehlgeschlagen");
  const uid = row.user_id as string;
  await asUser(db, uid, (c) =>
    c.query("update passkeys set counter=$2 where id=$1", [response.id, v.authenticationInfo.newCounter]),
  );
  return uid;
}

export async function listPasskeys(db: Db, userId: string) {
  const r = await db.query(`select id, label, created_at as "createdAt" from passkeys where user_id=$1 order by created_at`, [userId]);
  return r.rows as { id: string; label: string; createdAt: Date }[];
}

export async function deletePasskey(db: Db, userId: string, id: string) {
  await db.query("delete from passkeys where id=$1 and user_id=$2", [id, userId]);
}
