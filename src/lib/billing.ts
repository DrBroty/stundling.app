import type { Pool, PoolClient } from "pg";
import { AppError } from "./service";
import { billingEnabled, monthlyEquivalent, type Interval, createCheckout, createCustomer, createPortal, cancelAllSubscriptions, getSubscription, liveSubscriptions, mapStatus, updateSeats, type StripeSub } from "./stripe";
import { GRACE_DAYS, priceCents } from "./pricing";

type Db = Pool | PoolClient;

export type BillingRow = {
  status: "trial" | "active" | "past_due" | "canceled"; trialEndsAt: Date; periodEnd: Date | null; seats: number;
  syncedAmountCents: number | null; hasCustomer: boolean; hasSubscription: boolean;
};

export async function getBilling(db: Db, companyId: string): Promise<BillingRow | null> {
  const r = await db.query("select * from billing_status($1)", [companyId]);
  const x = r.rows[0];
  if (!x) return null;
  return {
    status: x.status, trialEndsAt: x.trial_ends_at, periodEnd: x.period_end, seats: x.seats,
    syncedAmountCents: x.synced_amount_cents, hasCustomer: x.has_customer, hasSubscription: x.has_subscription,
  };
}

export type Access =
  | { state: "ok" }                                     // Abrechnung aus oder bezahlt
  | { state: "trial"; daysLeft: number }                // Testphase läuft
  | { state: "grace"; daysLeft: number; reason: "trial" | "payment" } // abgelaufen bzw. Zahlung offen, noch nutzbar
  | { state: "locked" };

const DAY = 86400_000;

/** Zugriffsstatus. Ohne Stripe-Schlüssel immer „ok“. Reine Funktion, damit sie testbar ist. */
export function accessOf(b: BillingRow | null, now: Date, enabled = billingEnabled()): Access {
  if (!enabled || !b) return { state: "ok" };
  if (b.status === "active") return { state: "ok" };
  if (b.status === "past_due") {
    const until = (b.periodEnd ?? b.trialEndsAt).getTime() + GRACE_DAYS * DAY;
    return now.getTime() <= until ? { state: "grace", daysLeft: Math.max(0, Math.ceil((until - now.getTime()) / DAY)), reason: "payment" } : { state: "locked" };
  }
  const end = (b.status === "canceled" && b.periodEnd ? b.periodEnd : b.trialEndsAt).getTime();
  if (b.status === "trial" && now.getTime() <= end) return { state: "trial", daysLeft: Math.max(0, Math.ceil((end - now.getTime()) / DAY)) };
  const until = end + GRACE_DAYS * DAY;
  return now.getTime() <= until ? { state: "grace", daysLeft: Math.max(0, Math.ceil((until - now.getTime()) / DAY)), reason: "trial" } : { state: "locked" };
}

const base = () => (process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "");

/** Inhaber: Link zur Stripe-Kasse. Legt bei Bedarf den Stripe-Kunden an. */
export async function startCheckout(c: PoolClient, companyId: string, user: { email: string }, interval: Interval = "month"): Promise<string> {
  const role = (await c.query("select app_role_in($1) as r", [companyId])).rows[0]?.r;
  if (role !== "owner") throw new AppError("forbidden", "Nur der Inhaber kann das Abo abschließen");
  const b = await getBilling(c, companyId);
  if (!b) throw new AppError("not_found", "Firma nicht gefunden");
  if (b.hasSubscription && b.status === "active") throw new AppError("invalid", "Es gibt schon ein aktives Abo");
  if (b.hasSubscription && b.status === "past_due") throw new AppError("invalid", "Es gibt schon ein Abo mit offener Zahlung. Bitte unter „Zahlungsart, Rechnungen, Kündigung“ bezahlen.");
  const name = (await c.query("select name from companies where id=$1", [companyId])).rows[0].name as string;
  let customer = await customerOf(c, companyId);
  if (!customer) {
    customer = await createCustomer(companyId, name, user.email);
    await c.query("select billing_set_customer($1,$2)", [companyId, customer]);
  } else if ((await liveSubscriptions(customer)).length > 0) {
    // Gerade abgeschlossen, die Meldung von Stripe ist nur noch nicht da
    throw new AppError("invalid", "Es gibt schon ein Abo. Bitte die Seite in einer Minute neu laden.");
  }
  return createCheckout({
    companyId, customerId: customer, seats: b.seats, interval, trialEnd: b.status === "trial" ? b.trialEndsAt : null,
    successUrl: `${base()}/abo?firma=${companyId}&ok=1`, cancelUrl: `${base()}/abo?firma=${companyId}`,
  });
}

/**
 * Firma wird gelöscht: laufende Abos sofort beenden, sonst bucht Stripe weiter ab.
 * Aufruf nach dem Löschen in derselben Transaktion: Klappt das Beenden nicht, bleibt die Firma bestehen.
 */
export async function endBilling(customerId: string | null) {
  if (!billingEnabled() || !customerId) return;
  try {
    await cancelAllSubscriptions(customerId);
  } catch (e) {
    console.error("Abo beenden fehlgeschlagen", e);
    throw new AppError("billing", "Das Abo konnte gerade nicht beendet werden. Es wurde nichts gelöscht. Bitte später noch einmal versuchen.");
  }
}

/** Stripe-Kunde der Firma (nur für den Inhaber lesbar) */
export const customerOf = async (c: Db, companyId: string): Promise<string | null> =>
  (await c.query("select stripe_customer_id from billing where company_id=$1", [companyId])).rows[0]?.stripe_customer_id ?? null;

/** Ist die Firma zum Zeitpunkt `at` nutzbar? Ohne Stripe-Schlüssel immer ja. */
export async function companyOpen(db: Db, companyId: string, at = new Date()): Promise<boolean> {
  if (!billingEnabled()) return true;
  return accessOf(await getBilling(db, companyId), at).state !== "locked";
}

export const PAUSED = "Der Zugang dieser Firma ist wegen des Abos pausiert.";

export async function assertOpen(db: Db, companyId: string, at = new Date()) {
  if (!(await companyOpen(db, companyId, at))) throw new AppError("paused", PAUSED);
}

export async function openPortal(c: PoolClient, companyId: string): Promise<string> {
  const role = (await c.query("select app_role_in($1) as r", [companyId])).rows[0]?.r;
  if (role !== "owner") throw new AppError("forbidden", "Nur der Inhaber kann das Abo verwalten");
  const customer = await customerOf(c, companyId);
  if (!customer) throw new AppError("invalid", "Noch kein Abo vorhanden");
  return createPortal(customer, `${base()}/abo?firma=${companyId}`);
}

/** Webhook: übernimmt den Stand einer Subscription. */
export async function applySubscription(db: Db, sub: StripeSub): Promise<boolean> {
  let companyId = sub.metadata?.company_id ?? null;
  if (!companyId) companyId = (await db.query("select billing_company_by_customer($1) as id", [sub.customer])).rows[0]?.id ?? null;
  if (!companyId) return false;
  const end = sub.items.data[0]?.current_period_end ?? sub.current_period_end ?? null;
  const st = mapStatus(sub.status);
  await db.query("select billing_apply($1,$2,$3,$4,$5,$6)", [
    companyId, sub.customer, sub.id, st, end ? new Date(end * 1000) : null, sub.items.data[0]?.price.unit_amount != null ? monthlyEquivalent(sub.items.data[0].price.unit_amount, sub.items.data[0].price.recurring?.interval) : null,
  ]);
  return true;
}

export async function handleEvent(db: Db, event: { type: string; data: { object: Record<string, unknown> } }): Promise<void> {
  const o = event.data.object;
  if (event.type === "checkout.session.completed") {
    if (typeof o.subscription === "string") await applySubscription(db, await getSubscription(o.subscription));
  } else if (event.type.startsWith("customer.subscription.")) {
    await applySubscription(db, o as unknown as StripeSub);
  }
}

/** Passt den Abo-Betrag an die Platzzahl an, falls nötig. Fehler brechen die Seite nicht ab. */
export async function syncSeatsIfNeeded(db: Db, companyId: string, b: BillingRow): Promise<void> {
  if (!billingEnabled() || b.status !== "active" || !b.hasSubscription) return;
  if (b.syncedAmountCents === priceCents(b.seats)) return;
  try {
    const sub = (await db.query("select stripe_subscription_id as s from billing where company_id=$1", [companyId])).rows[0]?.s as string | undefined;
    if (!sub) return; // nur der Inhaber darf die Zeile lesen; sonst beim nächsten Besuch des Inhabers
    const amount = await updateSeats(sub, b.seats);
    const s = await getSubscription(sub);
    await applySubscription(db, { ...s, items: { data: [{ ...s.items.data[0], price: { ...s.items.data[0].price, unit_amount: s.items.data[0].price.recurring?.interval === "year" ? amount * 10 : amount } }] } });
  } catch (e) {
    console.error("Abo-Plätze abgleichen fehlgeschlagen", e);
  }
}
