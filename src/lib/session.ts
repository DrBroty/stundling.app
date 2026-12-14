import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { getPool } from "./db";
import { deviceLabel } from "./account";
import { createSession, deleteSession, getSessionUser, SESSION_DAYS, type SessionUser } from "./service";

export const SESSION_COOKIE = "stundling_session";

export async function startSession(userId: string) {
  const { token, expires } = await createSession(getPool(), userId, deviceLabel((await headers()).get("user-agent")));
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires,
    maxAge: SESSION_DAYS * 86400,
  });
}

export async function endSession() {
  const jar = await cookies();
  const t = jar.get(SESSION_COOKIE)?.value;
  if (t) await deleteSession(getPool(), t);
  jar.delete(SESSION_COOKIE);
}

export async function currentUser(): Promise<SessionUser | null> {
  const t = (await cookies()).get(SESSION_COOKIE)?.value;
  return t ? getSessionUser(getPool(), t) : null;
}

export async function requireUser(): Promise<SessionUser> {
  const u = await currentUser();
  if (!u) redirect("/login");
  return u;
}
