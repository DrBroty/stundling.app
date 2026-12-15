"use server";

import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { getPool } from "@/lib/db";
import { DEMO_LEITUNG, DEMO_TEAM } from "@/lib/demo";
import { isDemoMode } from "@/lib/hosts";
import { rateLimited } from "@/lib/ratelimit";
import { startSession } from "@/lib/session";

/** Meldet in der Demo direkt als Leitung oder Mitarbeiterin an. Geht nur im Demo-Container (eigene Datenbank). */
export async function demoLoginAction(f: FormData) {
  if (!isDemoMode()) notFound();
  const ip = (await headers()).get("x-forwarded-for")?.split(",")[0].trim() ?? "local";
  if (rateLimited(`demo:${ip}`, 30, 600_000)) redirect("/demo?fehler=1");
  const mail = f.get("rolle") === "team" ? DEMO_TEAM : DEMO_LEITUNG;
  const r = await getPool().query("select id from auth_user_by_email($1)", [mail]);
  if (!r.rows[0]) redirect("/demo?fehler=2");
  await startSession(r.rows[0].id);
  redirect("/app");
}
