import { cookies } from "next/headers";
import { getPool } from "@/lib/db";
import { rateLimited } from "@/lib/ratelimit";
import { AppError } from "@/lib/service";
import { stampByPin } from "@/lib/pin";
import { DEVICE_COOKIE, sha } from "@/lib/terminal";

export const dynamic = "force-dynamic";

/** Tablet: mit PIN stempeln. Fehlversuche zählt zusätzlich die Datenbank (5 Fehler = 15 Minuten Sperre je Terminal). */
export async function POST(req: Request) {
  const device = (await cookies()).get(DEVICE_COOKIE)?.value;
  if (!device) return Response.json({ error: "nicht gekoppelt" }, { status: 401 });
  if (rateLimited(`tpin:${sha(device).slice(0, 12)}`, 30, 60_000)) return Response.json({ error: "Zu viele Versuche" }, { status: 429 });
  const body = (await req.json().catch(() => ({}))) as { pin?: unknown };
  if (typeof body.pin !== "string" || !/^[0-9]{6}$/.test(body.pin)) return Response.json({ error: "PIN falsch" }, { status: 400 });
  try {
    const r = await stampByPin(getPool(), device, body.pin);
    return Response.json({ userName: r.userName, action: r.action, at: r.at.toISOString() }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    if (e instanceof AppError) return Response.json({ error: e.message, code: e.code }, { status: e.code === "locked" ? 423 : 400 });
    console.error(e);
    return Response.json({ error: "Unerwarteter Fehler" }, { status: 500 });
  }
}
