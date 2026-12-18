import "server-only"
import type Stripe from "stripe"
import type { SupabaseClient } from "@supabase/supabase-js"
import type { Database } from "@/types/database.types"
import { readSubscription } from "./subscription"

type Service = SupabaseClient<Database>

const idOf = (ref: string | { id: string } | null | undefined) => (typeof ref === "string" ? ref : (ref?.id ?? null))

function check(result: { error: unknown }, what: string) {
  if (result.error) throw new Error(`${what}: ${JSON.stringify(result.error)}`)
}

/**
 * Turns Stripe events into access. Stripe may deliver events twice or out of
 * order, so each handler reads the current state from Stripe rather than
 * trusting the event's copy, and is safe to run again. Throwing makes the
 * route answer 500, and Stripe retries.
 */
export async function handleStripeEvent(stripe: Stripe, supabase: Service, event: Stripe.Event): Promise<void> {
  const seen = await supabase.from("stripe_events").select("id").eq("id", event.id).maybeSingle()
  check(seen, "Reading stripe_events failed")
  if (seen.data) return

  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded":
      await completeCheckout(stripe, supabase, event.data.object.id, event.livemode)
      break
    case "customer.subscription.created":
    case "customer.subscription.updated":
    case "customer.subscription.deleted":
      await syncSubscription(stripe, supabase, event.data.object.id)
      break
    case "charge.refunded":
      // A partial refund keeps access.
      if (event.data.object.refunded) {
        await setPurchaseStatus(supabase, event.data.object.payment_intent, "refunded")
        await cancelRefundedSubscription(stripe, supabase, event.data.object.payment_intent)
      }
      break
    case "charge.dispute.created":
    case "charge.dispute.closed": {
      const dispute = await stripe.disputes.retrieve(event.data.object.id)
      await setPurchaseStatus(supabase, dispute.payment_intent, disputeStatus(dispute.status))
      break
    }
  }

  check(
    await supabase.from("stripe_events").upsert({ id: event.id, type: event.type }, { ignoreDuplicates: true }),
    "Saving stripe_events failed"
  )
}

/** An inquiry ("warning_") hasn't taken any money, so it doesn't suspend access. */
function disputeStatus(status: string): "paid" | "disputed" {
  return status === "won" || status === "prevented" || status.startsWith("warning_") ? "paid" : "disputed"
}

async function setPurchaseStatus(
  supabase: Service,
  paymentIntent: string | { id: string } | null,
  status: "paid" | "disputed" | "refunded"
) {
  const id = idOf(paymentIntent)
  if (!id) return
  // No match is fine: subscription payments aren't pack purchases.
  check(
    await supabase.rpc("set_purchase_status", { p_payment_intent_id: id, p_status: status }),
    "set_purchase_status failed"
  )
}

/**
 * A Pro payment refunded in full ends Pro at once, as the refund policy says.
 * Cancelling in Stripe also stops the next renewal. Does nothing for a payment
 * that wasn't for a subscription this app created.
 */
async function cancelRefundedSubscription(stripe: Stripe, supabase: Service, paymentIntent: string | { id: string } | null) {
  const id = idOf(paymentIntent)
  if (!id) return
  const payments = await stripe.invoicePayments.list({ payment: { type: "payment_intent", payment_intent: id }, limit: 1 })
  const invoiceId = idOf(payments.data[0]?.invoice)
  if (!invoiceId) return
  const invoice = await stripe.invoices.retrieve(invoiceId)
  const subscriptionId = idOf(invoice.parent?.subscription_details?.subscription)
  if (!subscriptionId) return

  const sub = await stripe.subscriptions.retrieve(subscriptionId)
  if (!sub.metadata.user_id) return
  // Already over: cancelling again would be an error, and it may be a retry.
  if (sub.status !== "canceled" && sub.status !== "incomplete_expired") await stripe.subscriptions.cancel(subscriptionId)
  await syncSubscription(stripe, supabase, subscriptionId)
}

/** Test payments only count for the admin, whatever route they came in by. */
async function isAllowedBuyer(supabase: Service, userId: string, livemode: boolean): Promise<boolean> {
  if (livemode) return true
  const { data, error } = await supabase.from("profiles").select("is_admin").eq("id", userId).maybeSingle()
  check({ error }, "Reading the profile failed")
  return data?.is_admin === true
}

async function completeCheckout(stripe: Stripe, supabase: Service, sessionId: string, livemode: boolean) {
  const session = await stripe.checkout.sessions.retrieve(sessionId, { expand: ["payment_intent.latest_charge"] })
  const { user_id: userId, pack_id: packId, edition, credit_purchase_ids: creditIds } = session.metadata ?? {}
  // Not a checkout this app created.
  if (!userId) return
  // Bank-style payments finish later and send async_payment_succeeded.
  if (session.payment_status === "unpaid") return
  if (!(await isAllowedBuyer(supabase, userId, livemode))) {
    console.error("Ignored a test-mode checkout from a non-admin user", session.id)
    return
  }

  if (session.mode === "subscription") {
    const subscriptionId = idOf(session.subscription)
    if (!subscriptionId) throw new Error(`Checkout ${session.id} has no subscription`)
    await syncSubscription(stripe, supabase, subscriptionId)
    if (creditIds) {
      check(
        await supabase
          .from("pack_purchases")
          .update({ credit_used_at: new Date().toISOString(), credit_subscription_id: subscriptionId })
          .in("id", creditIds.split(","))
          .eq("user_id", userId)
          .is("credit_used_at", null),
        "Marking the pack credit as used failed"
      )
    }
    return
  }

  if (!packId || (edition !== "core" && edition !== "kit")) throw new Error(`Checkout ${session.id} has no pack`)
  const payment = session.payment_intent
  check(
    await supabase.rpc("fulfil_pack_purchase", {
      p_user_id: userId,
      p_pack_id: packId,
      p_edition: edition,
      p_amount_cents: session.amount_total ?? 0,
      p_currency: session.currency ?? "usd",
      p_session_id: session.id,
      p_payment_intent_id: idOf(payment),
      p_livemode: livemode,
    }),
    "fulfil_pack_purchase failed"
  )

  // If the refund's own event came first it found no purchase, so apply it now.
  const charge = payment && typeof payment !== "string" ? payment.latest_charge : null
  if (charge && typeof charge !== "string" && charge.refunded) {
    await setPurchaseStatus(supabase, payment, "refunded")
  }
}

async function syncSubscription(stripe: Stripe, supabase: Service, subscriptionId: string) {
  // Taken before the read: if two syncs overlap, the later read wins.
  const syncedAt = new Date()
  const sub = await stripe.subscriptions.retrieve(subscriptionId)
  const userId = sub.metadata.user_id
  // Not a subscription this app created.
  if (!userId) return
  if (!(await isAllowedBuyer(supabase, userId, sub.livemode))) {
    console.error("Ignored a test-mode subscription from a non-admin user", sub.id)
    return
  }

  const state = readSubscription(sub, syncedAt)
  check(
    await supabase.rpc("sync_subscription", {
      p_subscription_id: sub.id,
      p_user_id: userId,
      p_customer_id: idOf(sub.customer)!,
      p_status: state.status,
      p_billing_interval: state.interval,
      p_current_period_end: state.currentPeriodEnd.toISOString(),
      p_cancels_at: state.cancelsAt?.toISOString() ?? null,
      p_livemode: sub.livemode,
      p_access_until: state.accessUntil.toISOString(),
      p_synced_at: syncedAt.toISOString(),
    }),
    "sync_subscription failed"
  )
}
