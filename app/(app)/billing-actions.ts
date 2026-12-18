"use server"

import { redirect } from "next/navigation"
import { revalidatePath } from "next/cache"
import * as z from "zod"
import type Stripe from "stripe"
import type { User } from "@supabase/supabase-js"
import { requireSession } from "@/lib/dal"
import { logAuditEvent } from "@/lib/audit"
import { priceFor } from "@/lib/billing/access"
import { hashUnlockCode, normalizeUnlockCode } from "@/lib/billing/codes"
import { couponTerms } from "@/lib/billing/credit"
import { EDITION_LABELS } from "@/lib/billing/plans"
import { getStripe, proPriceId, siteUrl, stripeLiveMode } from "@/lib/billing/stripe"
import { isDemoUser } from "@/lib/demo"
import { getBilling } from "@/lib/queries/billing"
import { createClient } from "@/lib/supabase/server"
import { createServiceClient } from "@/lib/supabase/service"

// Errors are returned, not thrown: Next.js hides thrown messages in production.
export type BillingFormState = { error?: string } | undefined

const DEMO_MESSAGE = "The demo account can't buy or redeem packs. Create your own free account first."
const NOT_OPEN_MESSAGE = "Buying isn't open yet. Please check back soon."
const STRIPE_FAILED_MESSAGE = "Couldn't open the payment page. Please try again."
/** Stripe's minimum is 30 minutes. */
const SESSION_MINUTES = 60

async function findCustomerId(userId: string, livemode: boolean): Promise<string | undefined> {
  const { data, error } = await createServiceClient()
    .from("stripe_customers")
    .select("stripe_customer_id")
    .eq("user_id", userId)
    .eq("livemode", livemode)
    .maybeSingle()
  if (error) throw error
  return data?.stripe_customer_id
}

/** The user's Stripe customer for the current mode, created on first use. */
async function getOrCreateCustomerId(stripe: Stripe, user: User): Promise<string> {
  const livemode = stripeLiveMode()!
  const existing = await findCustomerId(user.id, livemode)
  if (existing) return existing

  const customer = await stripe.customers.create({ email: user.email, metadata: { user_id: user.id } })
  const { error } = await createServiceClient()
    .from("stripe_customers")
    .upsert(
      { user_id: user.id, livemode, stripe_customer_id: customer.id },
      { onConflict: "user_id,livemode", ignoreDuplicates: true }
    )
  if (error) throw error
  // If two clicks raced, both use whichever customer was saved first.
  return (await findCustomerId(user.id, livemode)) ?? customer.id
}

/** Opens a Checkout page, closing any earlier unpaid one for the same thing so it can't be paid twice. */
async function createCheckout(
  stripe: Stripe,
  user: User,
  item: string,
  params: Stripe.Checkout.SessionCreateParams
): Promise<string> {
  const customer = await getOrCreateCustomerId(stripe, user)
  const open = await stripe.checkout.sessions.list({ customer, status: "open", limit: 100 })
  for (const session of open.data) {
    if (session.metadata?.item === item) await stripe.checkout.sessions.expire(session.id)
  }

  const session = await stripe.checkout.sessions.create({
    ...params,
    customer,
    client_reference_id: user.id,
    custom_text: {
      submit: {
        message: `By paying you agree to the [Terms of sale](${siteUrl("/terms")}). See the [Refund policy](${siteUrl("/refunds")}).`,
      },
    },
    metadata: { ...(params.metadata as Record<string, string>), user_id: user.id, item },
    expires_at: Math.floor(Date.now() / 1000) + SESSION_MINUTES * 60,
  })
  if (!session.url) throw new Error(`Checkout ${session.id} has no URL`)
  return session.url
}

const PackCheckoutSchema = z.object({ slug: z.string().min(1).max(200), edition: z.enum(["core", "kit"]) })

export async function buyPack(_prev: BillingFormState, formData: FormData): Promise<BillingFormState> {
  const user = await requireSession()
  if (isDemoUser(user)) return { error: DEMO_MESSAGE }
  const parsed = PackCheckoutSchema.safeParse({ slug: formData.get("slug"), edition: formData.get("edition") })
  if (!parsed.success) return { error: "Choose a pack to buy." }
  const { slug, edition } = parsed.data

  let url: string
  try {
    const billing = await getBilling(user)
    if (!billing.canBuy) return { error: NOT_OPEN_MESSAGE }

    const supabase = await createClient()
    const { data: pack, error } = await supabase
      .from("packs")
      .select("id, name, core_price_cents, kit_price_cents")
      .eq("slug", slug)
      .maybeSingle()
    if (error) throw error
    if (!pack) return { error: "That pack isn't available." }
    const price = priceFor(pack, edition, billing.owned.get(pack.id))
    if (price === null) return { error: "You already own this, or it isn't for sale." }

    url = await createCheckout(getStripe(), user, `pack:${pack.id}`, {
      mode: "payment",
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: "usd",
            unit_amount: price,
            product_data: { name: `${pack.name} (${EDITION_LABELS[edition]})` },
          },
        },
      ],
      metadata: { pack_id: pack.id, edition },
      success_url: siteUrl(`/packs/${slug}?checkout=success`),
      cancel_url: siteUrl(`/packs/${slug}`),
    })
  } catch (err) {
    console.error("buyPack failed", err)
    return { error: STRIPE_FAILED_MESSAGE }
  }
  redirect(url)
}

export async function startPro(_prev: BillingFormState, formData: FormData): Promise<BillingFormState> {
  const user = await requireSession()
  if (isDemoUser(user)) return { error: DEMO_MESSAGE }
  const interval = z.enum(["month", "year"]).safeParse(formData.get("interval"))
  if (!interval.success) return { error: "Choose monthly or yearly." }

  let url: string
  try {
    const billing = await getBilling(user)
    if (!billing.canBuy) return { error: NOT_OPEN_MESSAGE }
    if (billing.subscription) return { error: "You already have a Pro subscription. Manage it in Settings." }

    const stripe = getStripe()
    const { credit } = billing
    const coupon =
      credit &&
      (await stripe.coupons.create({
        ...couponTerms(credit.cents, interval.data),
        currency: "usd",
        name: "Pack price credit",
        max_redemptions: 1,
        redeem_by: Math.floor(Date.now() / 1000) + (SESSION_MINUTES + 5) * 60,
        metadata: { user_id: user.id },
      }))

    url = await createCheckout(stripe, user, "pro", {
      mode: "subscription",
      line_items: [{ price: proPriceId(interval.data), quantity: 1 }],
      ...(coupon && { discounts: [{ coupon: coupon.id }] }),
      subscription_data: { metadata: { user_id: user.id } },
      metadata: credit ? { credit_purchase_ids: credit.purchaseIds.join(",") } : {},
      success_url: siteUrl("/pricing?checkout=success"),
      cancel_url: siteUrl("/pricing"),
    })
  } catch (err) {
    console.error("startPro failed", err)
    return { error: STRIPE_FAILED_MESSAGE }
  }
  redirect(url)
}

/** Opens Stripe's own page for changing the card, seeing invoices or cancelling. */
export async function openBillingPortal(): Promise<BillingFormState> {
  const user = await requireSession()
  let url: string
  try {
    const livemode = stripeLiveMode()
    if (livemode === null) return { error: NOT_OPEN_MESSAGE }
    const customer = await findCustomerId(user.id, livemode)
    if (!customer) return { error: "There's nothing to manage yet." }
    url = (await getStripe().billingPortal.sessions.create({ customer, return_url: siteUrl("/settings") })).url
  } catch (err) {
    console.error("openBillingPortal failed", err)
    return { error: "Couldn't open the billing page. Please try again." }
  }
  redirect(url)
}

export async function redeemCode(_prev: BillingFormState, formData: FormData): Promise<BillingFormState> {
  const user = await requireSession()
  if (isDemoUser(user)) return { error: DEMO_MESSAGE }
  const invalid = { error: "That code isn't valid or has already been used. Check it and try again." }
  const code = normalizeUnlockCode(String(formData.get("code") ?? ""))
  if (!code) return invalid

  const { data, error } = await createServiceClient().rpc("redeem_unlock_code", {
    p_user_id: user.id,
    p_code_hash: hashUnlockCode(code),
  })
  if (error) {
    console.error("redeemCode failed", error)
    return { error: "Couldn't redeem the code. Please try again." }
  }
  const result = data as { status: string; slug?: string }
  if (result.status === "already_owned") {
    return { error: "You already own this pack, so the code hasn't been used. You can give it to someone else." }
  }
  if (result.status !== "redeemed") return invalid

  await logAuditEvent({
    userId: user.id,
    action: "pack.code_redeemed",
    objectType: "pack",
    newValue: { slug: result.slug ?? null },
  })
  revalidatePath("/packs")
  redirect(`/packs/${result.slug}?redeemed=1`)
}
