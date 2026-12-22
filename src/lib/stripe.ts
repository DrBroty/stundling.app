import { createHmac, timingSafeEqual } from "node:crypto";
import { priceCents, yearlyCents } from "./pricing";

export type Interval = "month" | "year";

/** Abrechnung ist nur aktiv, wenn der geheime Schlüssel gesetzt ist. Sonst bleibt alles beim Alten. */
export const billingEnabled = () => !!process.env.STRIPE_SECRET_KEY;

type Params = Record<string, string | number | undefined>;

async function call<T>(method: "GET" | "POST" | "DELETE", path: string, params: Params = {}): Promise<T> {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new Error("Stripe nicht konfiguriert");
  const body = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined) body.set(k, String(v));
  const res = await fetch(`https://api.stripe.com/v1${path}${method === "GET" && body.size ? `?${body}` : ""}`, {
    method,
    headers: { Authorization: `Bearer ${key}`, ...(method === "POST" ? { "Content-Type": "application/x-www-form-urlencoded" } : {}) },
    body: method === "POST" ? body : undefined,
  });
  const json = (await res.json()) as T & { error?: { message?: string; code?: string } };
  if (!res.ok) throw Object.assign(new Error(`Stripe: ${json.error?.message ?? res.status}`), { code: json.error?.code });
  return json;
}

/** Betrag je Abrechnungszeitraum: Jahreszahlung = 10 Monate (2 Monate gratis) */
export const amountFor = (seats: number, interval: Interval) => (interval === "year" ? yearlyCents(seats) : priceCents(seats));
/** Monatlicher Gegenwert eines Stripe-Betrags (für den Vergleich mit dem Tarif) */
export const monthlyEquivalent = (unitAmount: number, interval: string | undefined) => (interval === "year" ? Math.round(unitAmount / 10) : unitAmount);

export async function createCustomer(companyId: string, name: string, email: string): Promise<string> {
  const c = await call<{ id: string }>("POST", "/customers", { name, email, "metadata[company_id]": companyId });
  return c.id;
}

export async function createCheckout(o: {
  companyId: string; customerId: string; seats: number; interval: Interval; trialEnd: Date | null; successUrl: string; cancelUrl: string;
}): Promise<string> {
  const p: Params = {
    mode: "subscription",
    customer: o.customerId,
    client_reference_id: o.companyId,
    success_url: o.successUrl,
    cancel_url: o.cancelUrl,
    "line_items[0][quantity]": 1,
    "line_items[0][price_data][currency]": "eur",
    "line_items[0][price_data][unit_amount]": amountFor(o.seats, o.interval),
    "line_items[0][price_data][recurring][interval]": o.interval,
    allow_promotion_codes: "true",
    "line_items[0][price_data][product_data][name]": "Stundling",
    "subscription_data[metadata][company_id]": o.companyId,
    "billing_address_collection": "required",
    "tax_id_collection[enabled]": "true",
    "customer_update[name]": "auto",
    "customer_update[address]": "auto",
  };
  // Restliche Testphase mitnehmen (Stripe verlangt mindestens 48 Stunden in der Zukunft)
  if (o.trialEnd && o.trialEnd.getTime() > Date.now() + 49 * 3600_000) p["subscription_data[trial_end]"] = Math.floor(o.trialEnd.getTime() / 1000);
  const s = await call<{ url: string }>("POST", "/checkout/sessions", p);
  return s.url;
}

export async function createPortal(customerId: string, returnUrl: string): Promise<string> {
  const s = await call<{ url: string }>("POST", "/billing_portal/sessions", { customer: customerId, return_url: returnUrl });
  return s.url;
}

export type StripeSub = {
  id: string; customer: string; status: string; metadata?: { company_id?: string };
  items: { data: { id: string; current_period_end?: number; price: { unit_amount: number | null; product: string; recurring?: { interval?: string } } }[] };
  current_period_end?: number;
};

export const getSubscription = (id: string) => call<StripeSub>("GET", `/subscriptions/${encodeURIComponent(id)}`);

/** Alle Abos eines Kunden, die noch laufen (auch mit offener Zahlung) */
export async function liveSubscriptions(customerId: string): Promise<StripeSub[]> {
  const r = await call<{ data: StripeSub[] }>("GET", "/subscriptions", { customer: customerId, status: "all", limit: 100 })
    .catch((e) => { if ((e as { code?: string }).code === "resource_missing") return { data: [] }; throw e; }); // Kunde bei Stripe schon weg
  return r.data.filter((s) => s.status !== "canceled" && s.status !== "incomplete_expired");
}

/** Beendet alle laufenden Abos eines Kunden sofort */
export async function cancelAllSubscriptions(customerId: string) {
  for (const s of await liveSubscriptions(customerId)) await call("DELETE", `/subscriptions/${encodeURIComponent(s.id)}`);
}

/** Passt den Betrag einer laufenden Subscription an die aktuelle Platzzahl an (ohne Nachberechnung). */
export async function updateSeats(subscriptionId: string, seats: number): Promise<number> {
  const sub = await getSubscription(subscriptionId);
  const item = sub.items.data[0];
  const interval: Interval = item.price.recurring?.interval === "year" ? "year" : "month";
  const amount = amountFor(seats, interval);
  if (item.price.unit_amount !== amount) {
    await call("POST", `/subscriptions/${encodeURIComponent(subscriptionId)}`, {
      "items[0][id]": item.id,
      "items[0][price_data][currency]": "eur",
      "items[0][price_data][product]": item.price.product,
      "items[0][price_data][unit_amount]": amount,
      "items[0][price_data][recurring][interval]": interval,
      proration_behavior: "none",
    });
  }
  return monthlyEquivalent(amount, interval);
}

/** Prüft die Webhook-Signatur („Stripe-Signature: t=…,v1=…“). */
export function verifyWebhook(payload: string, header: string | null, secret: string, now = Date.now(), toleranceSec = 300): boolean {
  if (!header) return false;
  const parts = Object.fromEntries(header.split(",").map((p) => p.split("=", 2) as [string, string]));
  const t = Number(parts.t);
  if (!Number.isFinite(t) || Math.abs(now / 1000 - t) > toleranceSec) return false;
  const expected = createHmac("sha256", secret).update(`${t}.${payload}`).digest();
  return header.split(",").filter((p) => p.startsWith("v1=")).some((p) => {
    const sig = Buffer.from(p.slice(3), "hex");
    return sig.length === expected.length && timingSafeEqual(sig, expected);
  });
}

/** Stripe-Status → unser Status */
export function mapStatus(s: string): "active" | "past_due" | "canceled" {
  if (s === "active" || s === "trialing") return "active";
  if (s === "past_due" || s === "unpaid" || s === "incomplete") return "past_due";
  return "canceled";
}
