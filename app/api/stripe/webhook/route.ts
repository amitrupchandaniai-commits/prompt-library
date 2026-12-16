import type Stripe from "stripe"
import { getStripe, stripeLiveMode } from "@/lib/billing/stripe"
import { handleStripeEvent } from "@/lib/billing/webhook"
import { createServiceClient } from "@/lib/supabase/service"

// Called by Stripe, not a signed-in user: proxy.ts skips this path, and the
// signature check below is what proves who sent it.
export async function POST(request: Request) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET?.trim()
  if (!secret || stripeLiveMode() === null) {
    console.error("Stripe webhook called, but STRIPE_SECRET_KEY or STRIPE_WEBHOOK_SECRET isn't set")
    return new Response("Not configured", { status: 503 })
  }

  const stripe = getStripe()
  let event: Stripe.Event
  try {
    event = await stripe.webhooks.constructEventAsync(
      await request.text(),
      request.headers.get("stripe-signature") ?? "",
      secret
    )
  } catch {
    return new Response("Invalid signature", { status: 400 })
  }

  // A leftover test endpoint must never grant access once the site is live.
  if (event.livemode !== stripeLiveMode()) return new Response("Ignored: wrong mode")

  try {
    await handleStripeEvent(stripe, createServiceClient(), event)
  } catch (err) {
    console.error("Stripe webhook failed", event.id, event.type, err)
    return new Response("Failed", { status: 500 })
  }
  return new Response("OK")
}
