import { NextResponse } from "next/server";
import { getPool } from "@/lib/db";
import { startSession } from "@/lib/session";
import { rateLimited } from "@/lib/ratelimit";
import { AppError } from "@/lib/service";
import { passkeyLoginVerify } from "@/lib/webauthn";
import { errorResponse, takeChallengeCookie } from "../../_util";

export async function POST(req: Request) {
  try {
    const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "local";
    if (rateLimited(`pklogin:${ip}`, 20, 5 * 60_000)) throw new AppError("rate", "Zu viele Versuche. Bitte kurz warten.");
    const body = await req.json();
    const challengeId = await takeChallengeCookie();
    const userId = await passkeyLoginVerify(getPool(), challengeId, body.response);
    await startSession(userId);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
