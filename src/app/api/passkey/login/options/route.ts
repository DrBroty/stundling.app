import { NextResponse } from "next/server";
import { getPool } from "@/lib/db";
import { passkeyLoginOptions } from "@/lib/webauthn";
import { errorResponse, setChallengeCookie } from "../../_util";

export async function POST() {
  try {
    const { options, challengeId } = await passkeyLoginOptions(getPool());
    await setChallengeCookie(challengeId);
    return NextResponse.json(options);
  } catch (e) {
    return errorResponse(e);
  }
}
