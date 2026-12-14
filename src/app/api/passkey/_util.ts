import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { AppError } from "@/lib/service";

export const CHALLENGE_COOKIE = "stundling_wa";

export async function setChallengeCookie(id: string) {
  (await cookies()).set(CHALLENGE_COOKIE, id, {
    httpOnly: true, sameSite: "strict", secure: process.env.NODE_ENV === "production", path: "/api/passkey", maxAge: 300,
  });
}

export async function takeChallengeCookie(): Promise<string> {
  const jar = await cookies();
  const id = jar.get(CHALLENGE_COOKIE)?.value;
  jar.delete(CHALLENGE_COOKIE);
  if (!id) throw new AppError("challenge", "Anfrage abgelaufen. Bitte erneut versuchen.");
  return id;
}

export function errorResponse(e: unknown) {
  if (e instanceof AppError) return NextResponse.json({ error: e.message }, { status: e.code === "unauth" ? 401 : 400 });
  console.error(e);
  return NextResponse.json({ error: "Unerwarteter Fehler" }, { status: 500 });
}
