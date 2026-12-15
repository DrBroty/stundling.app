import { cookies } from "next/headers";
import { getPool } from "@/lib/db";
import { rateLimited } from "@/lib/ratelimit";
import { codeStatus, DEVICE_COOKIE, sha } from "@/lib/terminal";

export const dynamic = "force-dynamic";

/** Tablet: wurde der aktuelle Code benutzt? */
export async function POST(req: Request) {
  const device = (await cookies()).get(DEVICE_COOKIE)?.value;
  if (!device) return Response.json({ error: "nicht gekoppelt" }, { status: 401 });
  if (rateLimited(`tstat:${sha(device).slice(0, 12)}`, 120, 60_000)) return Response.json({ error: "zu viele Anfragen" }, { status: 429 });
  const body = (await req.json().catch(() => ({}))) as { code?: string };
  if (typeof body.code !== "string" || body.code.length > 64) return Response.json({ error: "ungültig" }, { status: 400 });
  const s = await codeStatus(getPool(), device, body.code);
  return Response.json(s, { headers: { "Cache-Control": "no-store" } });
}
