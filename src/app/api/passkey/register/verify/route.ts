import { NextResponse } from "next/server";
import { asUser, getPool } from "@/lib/db";
import { currentUser } from "@/lib/session";
import { AppError } from "@/lib/service";
import { passkeyRegistrationVerify } from "@/lib/webauthn";
import { errorResponse, takeChallengeCookie } from "../../_util";

export async function POST(req: Request) {
  try {
    const user = await currentUser();
    if (!user) throw new AppError("unauth", "Nicht angemeldet");
    const body = await req.json();
    const challengeId = await takeChallengeCookie();
    await asUser(getPool(), user.id, (c) => passkeyRegistrationVerify(c, user.id, challengeId, body.response, body.label));
    return NextResponse.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
