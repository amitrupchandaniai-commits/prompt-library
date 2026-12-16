import type Stripe from "stripe"
import type { BillingInterval } from "./plans"

const DAY_MS = 24 * 60 * 60 * 1000
/** Extra time after a period ends, so a late renewal message doesn't cut anyone off. */
const RENEWAL_GRACE_DAYS = 3
/** How long Pro lasts after a failed renewal while Stripe retries the card. */
const FAILED_PAYMENT_GRACE_DAYS = 7

/** Statuses where starting a second subscription could bill the user twice. */
export const OPEN_SUBSCRIPTION_STATUSES = ["active", "trialing", "past_due", "unpaid", "paused"]

export type SubscriptionState = {
  status: string
  interval: BillingInterval
  currentPeriodEnd: Date
  cancelsAt: Date | null
  accessUntil: Date
}

/** What a Stripe subscription means for Pro access. */
export function readSubscription(sub: Stripe.Subscription, now = new Date()): SubscriptionState {
  const item = sub.items.data[0]
  if (!item) throw new Error(`Subscription ${sub.id} has no items`)
  const periodStart = new Date(item.current_period_start * 1000)
  const currentPeriodEnd = new Date(item.current_period_end * 1000)
  const cancelsAt = sub.cancel_at ? new Date(sub.cancel_at * 1000) : sub.cancel_at_period_end ? currentPeriodEnd : null

  // canceled, unpaid, paused, incomplete and incomplete_expired: no access.
  let accessUntil = now
  if (sub.status === "active" || sub.status === "trialing") {
    const renewal = new Date(currentPeriodEnd.getTime() + RENEWAL_GRACE_DAYS * DAY_MS)
    accessUntil = cancelsAt && cancelsAt < renewal ? cancelsAt : renewal
  } else if (sub.status === "past_due") {
    // The period has already rolled over, unpaid, so count from its start.
    accessUntil = new Date(periodStart.getTime() + FAILED_PAYMENT_GRACE_DAYS * DAY_MS)
  }

  return {
    status: sub.status,
    interval: item.price.recurring?.interval === "year" ? "year" : "month",
    currentPeriodEnd,
    cancelsAt,
    accessUntil,
  }
}
