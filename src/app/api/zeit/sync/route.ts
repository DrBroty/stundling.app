import { NextResponse } from "next/server";
import { asUser, getPool } from "@/lib/db";
import { currentUser } from "@/lib/session";
import { rateLimited } from "@/lib/ratelimit";
import { AppError } from "@/lib/service";
import { applyStampEvent, getLastSync, getRunning, runState, touchSync } from "@/lib/worktime";

export const dynamic = "force-dynamic";
const MAX_EVENTS = 200;

/**
 * Nimmt Stempel-Ereignisse der App entgegen (live oder nach Offline-Phase gesammelt).
 * Jedes Ereignis läuft einzeln in einer eigenen Transaktion mit Benutzerkontext (RLS).
 * Antwort: je Ereignis ok / ignored / error. Die App entfernt alles außer Netzwerkfehlern aus der Warteschlange.
 */
export async function POST(req: Request) {
  const origin = req.headers.get("origin");
  if (origin && (!URL.canParse(origin) || new URL(origin).host !== req.headers.get("host"))) {
    return NextResponse.json({ error: "Fremder Ursprung" }, { status: 403 });
  }
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Nicht angemeldet" }, { status: 401 });
  if (rateLimited(`sync:${user.id}`, 120, 60_000)) return NextResponse.json({ error: "Zu viele Anfragen" }, { status: 429 });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Ungültige Anfrage" }, { status: 400 });
  }
  const events = (body as { events?: unknown })?.events;
  if (!Array.isArray(events) || events.length > MAX_EVENTS) {
    return NextResponse.json({ error: "Ungültige Anfrage" }, { status: 400 });
  }
  const dev = (body as { deviceId?: unknown }).deviceId ?? (events[0] as { deviceId?: unknown } | undefined)?.deviceId;
  const deviceId = typeof dev === "string" && dev.length > 0 && dev.length <= 64 && dev !== "unbekannt" ? dev : null;
  const results: { status: "ok" | "ignored" | "error"; reason?: string }[] = [];
  // Letzter Serverkontakt vor diesem Stapel: Offline-Zeiten dürfen nicht davor liegen.
  const lastSync = await asUser(getPool(), user.id, (c) => getLastSync(c, user.id, deviceId));
  const now = new Date();
  for (const ev of events) {
    try {
      results.push(await asUser(getPool(), user.id, (c) => applyStampEvent(c, user.id, ev, now, lastSync)));
    } catch (e) {
      if (e instanceof AppError) results.push({ status: "error", reason: e.message });
      else {
        console.error(e);
        return NextResponse.json({ error: "Serverfehler", results }, { status: 500 }); // Rest bleibt in der Warteschlange
      }
    }
  }
  // Was laut Server gerade läuft: Das Gerät zeigt damit den echten Stand, auch wenn die Seite aus dem Speicher kam.
  const { running, serverTime } = await asUser(getPool(), user.id, async (c) => {
    await touchSync(c, user.id, now, deviceId);
    const readAt = new Date();
    return { running: runState(await getRunning(c, user.id)), serverTime: readAt.toISOString() };
  });
  return NextResponse.json({ results, serverTime, running });
}
