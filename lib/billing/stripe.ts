import "server-only"
import Stripe from "stripe"
import type { BillingInterval } from "./plans"

/** True for live keys, false for test keys, null if there's no usable key. */
export function stripeLiveMode(): boolean | null {
  const match = process.env.STRIPE_SECRET_KEY?.trim().match(/^(?:sk|rk)_(live|test)_/)
  return match ? match[1] === "live" : null
}

/**
 * Who can pay. With test keys that's the admin only: anyone can type Stripe's
 * public test card number, so an open test checkout would give packs away.
 */
export function canCheckout(isAdmin: boolean): boolean {
  const live = stripeLiveMode()
  return live === true || (live === false && isAdmin)
}

let client: { key: string; stripe: Stripe } | undefined

export function getStripe(): Stripe {
  const key = process.env.STRIPE_SECRET_KEY?.trim()
  if (!key || stripeLiveMode() === null) throw new Error("STRIPE_SECRET_KEY is missing or isn't a Stripe secret key")
  if (client?.key !== key) client = { key, stripe: new Stripe(key) }
  return client.stripe
}

export function proPriceId(interval: BillingInterval): string {
  const name = interval === "month" ? "STRIPE_PRICE_PRO_MONTHLY" : "STRIPE_PRICE_PRO_YEARLY"
  const id = process.env[name]?.trim()
  if (!id) throw new Error(`${name} is not set`)
  return id
}

export function siteUrl(path: string): string {
  return new URL(path, process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000").toString()
}
