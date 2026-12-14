import { NextResponse } from "next/server";
import { asUser, getPool } from "@/lib/db";
import { currentUser } from "@/lib/session";
import { AppError } from "@/lib/service";
import { passkeyRegistrationOptions } from "@/lib/webauthn";
import { errorResponse, setChallengeCookie } from "../../_util";

export async function POST() {
  try {
    const user = await currentUser();
    if (!user) throw new AppError("unauth", "Nicht angemeldet");
    const { options, challengeId } = await asUser(getPool(), user.id, (c) => passkeyRegistrationOptions(c, user));
    await setChallengeCookie(challengeId);
    return NextResponse.json(options);
  } catch (e) {
    return errorResponse(e);
  }
}
