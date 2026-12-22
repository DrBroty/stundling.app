import { cookies } from "next/headers";
import QRCode from "qrcode";
import { getPool } from "@/lib/db";
import { rateLimited } from "@/lib/ratelimit";
import { DEVICE_COOKIE, newCode, sha } from "@/lib/terminal";

export const dynamic = "force-dynamic";

/** Tablet: neuer QR-Code (Cookie = Geräteschlüssel). */
export async function POST() {
  const device = (await cookies()).get(DEVICE_COOKIE)?.value;
  if (!device) return Response.json({ error: "nicht gekoppelt" }, { status: 401 });
  if (rateLimited(`tcode:${sha(device).slice(0, 12)}`, 60, 60_000)) return Response.json({ error: "zu viele Anfragen" }, { status: 429 });
  const r = await newCode(getPool(), device);
  if (!r) return Response.json({ error: "Terminal nicht mehr gültig" }, { status: 401 });
  const url = `${(process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "")}/s/${r.code}`;
  const svg = await QRCode.toString(url, { type: "svg", margin: 1, errorCorrectionLevel: "M" });
  return Response.json({ code: r.code, svg, expiresAt: r.expiresAt.toISOString(), now: new Date().toISOString() }, { headers: { "Cache-Control": "no-store" } });
}
