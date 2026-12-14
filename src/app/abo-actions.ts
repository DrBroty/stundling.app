"use server";

import { redirect } from "next/navigation";
import { asUser, getPool } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { AppError } from "@/lib/service";
import { openPortal, startCheckout } from "@/lib/billing";
import { billingEnabled } from "@/lib/stripe";

const str = (f: FormData, k: string) => String(f.get(k) ?? "");

async function go(f: FormData, fn: (c: import("pg").PoolClient, companyId: string, email: string) => Promise<string>) {
  const companyId = str(f, "companyId");
  let url: string;
  try {
    if (!billingEnabled()) throw new AppError("invalid", "Bezahlung ist noch nicht eingerichtet");
    const user = await requireUser();
    url = await asUser(getPool(), user.id, (c) => fn(c, companyId, user.email));
  } catch (e) {
    console.error(e);
    const msg = e instanceof AppError ? e.message : "Die Bezahlseite ist gerade nicht erreichbar. Bitte später noch einmal versuchen.";
    redirect(`/abo?firma=${encodeURIComponent(companyId)}&fehler=${encodeURIComponent(msg)}`);
  }
  redirect(url);
}

export async function checkoutAction(f: FormData) {
  await go(f, (c, id, email) => startCheckout(c, id, { email }, str(f, "interval") === "year" ? "year" : "month"));
}

export async function portalAction(f: FormData) {
  await go(f, (c, id) => openPortal(c, id));
}
