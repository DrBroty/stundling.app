"use server";

import { revalidatePath } from "next/cache";
import { asUser, getPool } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { pushEnabled, pushEndpointOk } from "@/lib/push";
import { z } from "zod";
import type { FormState } from "./actions";

const sub = z.object({
  endpoint: z.string().max(1000).refine(pushEndpointOk),
  p256dh: z.string().min(10).max(200),
  auth: z.string().min(10).max(100),
  device: z.string().max(200).default(""),
});

export async function savePushAction(input: { endpoint: string; p256dh: string; auth: string; device: string }): Promise<{ error?: string }> {
  const user = await requireUser();
  if (!pushEnabled()) return { error: "Benachrichtigungen sind noch nicht eingerichtet" };
  const p = sub.safeParse(input);
  if (!p.success) return { error: "Dieser Browser wird für Benachrichtigungen nicht unterstützt" };
  await asUser(getPool(), user.id, (c) => c.query("select push_register($1,$2,$3,$4)", [p.data.endpoint, p.data.p256dh, p.data.auth, p.data.device]));
  revalidatePath("/app/konto");
  return {};
}

export async function removePushAction(endpoint: string): Promise<{ error?: string }> {
  const user = await requireUser();
  await asUser(getPool(), user.id, (c) => c.query("delete from push_subscriptions where endpoint = $1", [String(endpoint)]));
  revalidatePath("/app/konto");
  return {};
}

export async function savePrefsAction(_: FormState, f: FormData): Promise<FormState> {
  const user = await requireUser();
  const on = (k: string) => f.get(k) === "on";
  await asUser(getPool(), user.id, (c) =>
    c.query(
      `insert into push_prefs(user_id, plan, absence, reminder, staffing) values ($1,$2,$3,$4,$5)
       on conflict (user_id) do update set plan=excluded.plan, absence=excluded.absence, reminder=excluded.reminder, staffing=excluded.staffing`,
      [user.id, on("plan"), on("absence"), on("reminder"), on("staffing")],
    ),
  );
  return { ok: "Gespeichert." };
}
