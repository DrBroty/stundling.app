import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { createHmac } from "node:crypto";
import { addMember, app, closeDb, makeCompany, resetDb, setupDb } from "./helpers";
import { asUser } from "../src/lib/db";
import { accessOf, applySubscription, getBilling, type BillingRow } from "../src/lib/billing";
import { amountFor, mapStatus, monthlyEquivalent, verifyWebhook } from "../src/lib/stripe";
import { priceCents, yearlyCents } from "../src/lib/pricing";

beforeAll(setupDb);
beforeEach(resetDb);
afterAll(closeDb);

const as = <T>(u: string, fn: Parameters<typeof asUser<T>>[2]) => asUser(app, u, fn);
const D = 86400_000;
const row = (x: Partial<BillingRow> = {}): BillingRow => ({
  status: "trial", trialEndsAt: new Date(Date.now() + 10 * D), periodEnd: null, seats: 3, syncedAmountCents: null, hasCustomer: false, hasSubscription: false, ...x,
});

describe("Preise", () => {
  it("Stufen laut Tarif", () => {
    expect(priceCents(1)).toBe(200);
    expect(priceCents(49)).toBe(9800);
    expect(priceCents(50)).toBe(9900);
    expect(priceCents(149)).toBe(9900);
    expect(priceCents(150)).toBe(19900);
    expect(priceCents(299)).toBe(19900);
    expect(priceCents(300)).toBe(34900);
    expect(priceCents(5000)).toBe(34900);
    expect(priceCents(0)).toBe(200);
  });
  it("Jahreszahlung = 10 Monate", () => {
    expect(yearlyCents(10)).toBe(20000);
    expect(amountFor(10, "year")).toBe(20000);
    expect(monthlyEquivalent(20000, "year")).toBe(2000);
    expect(monthlyEquivalent(2000, "month")).toBe(2000);
  });
});

describe("Zugriff", () => {
  const now = new Date();
  it("ohne Stripe-Schlüssel immer frei", () => {
    expect(accessOf(row({ trialEndsAt: new Date(0) }), now, false)).toEqual({ state: "ok" });
  });
  it("Testphase, Schonfrist, gesperrt", () => {
    expect(accessOf(row({ trialEndsAt: new Date(now.getTime() + 10 * D) }), now, true)).toEqual({ state: "trial", daysLeft: 10 });
    expect(accessOf(row({ trialEndsAt: new Date(now.getTime() - 2 * D) }), now, true).state).toBe("grace");
    expect(accessOf(row({ trialEndsAt: new Date(now.getTime() - 9 * D) }), now, true)).toEqual({ state: "locked" });
  });
  it("aktiv, Zahlung offen, gekündigt", () => {
    expect(accessOf(row({ status: "active" }), now, true)).toEqual({ state: "ok" });
    expect(accessOf(row({ status: "past_due", periodEnd: new Date(now.getTime() - 2 * D) }), now, true).state).toBe("grace");
    expect(accessOf(row({ status: "past_due", periodEnd: new Date(now.getTime() - 20 * D) }), now, true).state).toBe("locked");
    expect(accessOf(row({ status: "canceled", periodEnd: new Date(now.getTime() + 5 * D) }), now, true).state).toBe("grace");
    expect(accessOf(row({ status: "canceled", periodEnd: new Date(now.getTime() - 30 * D) }), now, true)).toEqual({ state: "locked" });
  });
  it("Stripe-Status", () => {
    expect(mapStatus("trialing")).toBe("active");
    expect(mapStatus("unpaid")).toBe("past_due");
    expect(mapStatus("canceled")).toBe("canceled");
  });
});

describe("Webhook-Signatur", () => {
  const secret = "whsec_test";
  const sign = (body: string, t: number) => `t=${t},v1=${createHmac("sha256", secret).update(`${t}.${body}`).digest("hex")}`;
  it("gültig, manipuliert, alt", () => {
    const now = Date.now();
    const t = Math.floor(now / 1000);
    expect(verifyWebhook("{}", sign("{}", t), secret, now)).toBe(true);
    expect(verifyWebhook("{x}", sign("{}", t), secret, now)).toBe(false);
    expect(verifyWebhook("{}", sign("{}", t - 1000), secret, now)).toBe(false);
    expect(verifyWebhook("{}", null, secret, now)).toBe(false);
    expect(verifyWebhook("{}", "t=1,v1=zz", secret, now)).toBe(false);
  });
});

describe("Abo in der Datenbank", () => {
  it("neue Firma hat 30 Tage Test, Mitglieder sehen den Status, Plätze = Mitglieder", async () => {
    const o = await makeCompany("A");
    const e = await addMember(o.userId, o.companyId, "employee");
    const b = await as(e.userId, (c) => getBilling(c, o.companyId));
    expect(b?.status).toBe("trial");
    expect(b?.seats).toBe(2);
    const days = (b!.trialEndsAt.getTime() - Date.now()) / D;
    expect(days).toBeGreaterThan(29);
    expect(days).toBeLessThan(30.1);
  });

  it("Mandantentrennung: fremde Firma liefert nichts, Tabelle nur für Inhaber lesbar", async () => {
    const a = await makeCompany("A");
    const b = await makeCompany("B");
    const e = await addMember(a.userId, a.companyId, "employee");
    expect(await as(b.userId, (c) => getBilling(c, a.companyId))).toBeNull();
    expect((await as(e.userId, (c) => c.query("select * from billing"))).rows).toHaveLength(0);
    expect((await as(a.userId, (c) => c.query("select * from billing"))).rows).toHaveLength(1);
    await expect(as(e.userId, (c) => c.query("update billing set status='active'"))).rejects.toThrow();
    await expect(as(a.userId, (c) => c.query("update billing set status='active'"))).rejects.toThrow(); // auch der Inhaber nicht direkt
    await expect(as(e.userId, (c) => c.query("select billing_set_customer($1,'cus_x')", [a.companyId]))).rejects.toThrow();
  });

  it("Webhook übernimmt die Subscription (Jahres-Betrag als Monatswert)", async () => {
    const a = await makeCompany("A");
    await as(a.userId, (c) => c.query("select billing_set_customer($1,'cus_1')", [a.companyId]));
    const sub = {
      id: "sub_1", customer: "cus_1", status: "active", metadata: {},
      items: { data: [{ id: "si_1", current_period_end: Math.floor(Date.now() / 1000) + 30 * 86400, price: { unit_amount: 2000, product: "prod_1", recurring: { interval: "year" } } }] },
    };
    expect(await applySubscription(app, sub)).toBe(true);
    const r = (await as(a.userId, (c) => c.query("select status, synced_amount_cents from billing"))).rows[0];
    expect(r).toEqual({ status: "active", synced_amount_cents: 200 });
    expect(await applySubscription(app, { ...sub, customer: "cus_unbekannt" })).toBe(false);
    await applySubscription(app, { ...sub, status: "canceled" });
    expect((await getBilling(app, a.companyId).catch(() => null)) ?? null).toBeNull(); // ohne Benutzerkontext nichts sichtbar
  });
});
