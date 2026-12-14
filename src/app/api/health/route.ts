import { NextResponse } from "next/server";
import { getPool } from "@/lib/db";
import { checkHealth } from "@/lib/health";

export const dynamic = "force-dynamic";

/** Für Statusseite und Überwachung (Uptime Kuma): ohne Anmeldung, ohne Daten. 200 = Datenbank erreichbar, 503 = nicht. */
export async function GET() {
  let pool;
  try {
    pool = getPool();
  } catch {
    return NextResponse.json({ ok: false, commit: process.env.GIT_SHA ?? "unknown" }, { status: 503, headers: { "cache-control": "no-store" } });
  }
  const r = await checkHealth(pool);
  return NextResponse.json({ ...r.body, commit: process.env.GIT_SHA ?? "unknown" }, { status: r.status, headers: { "cache-control": "no-store" } });
}
