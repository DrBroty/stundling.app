import { getPool } from "@/lib/db";
import { handleEvent } from "@/lib/billing";
import { verifyWebhook } from "@/lib/stripe";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) return new Response("nicht konfiguriert", { status: 404 });
  const body = await req.text();
  if (!verifyWebhook(body, req.headers.get("stripe-signature"), secret)) return new Response("Signatur ungültig", { status: 400 });
  try {
    await handleEvent(getPool(), JSON.parse(body));
  } catch (e) {
    console.error("Stripe-Webhook", e);
    return new Response("Fehler", { status: 500 }); // Stripe wiederholt
  }
  return new Response("ok");
}
