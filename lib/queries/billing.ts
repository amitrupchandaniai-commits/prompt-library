import "server-only"
import type { User } from "@supabase/supabase-js"
import { createClient } from "@/lib/supabase/server"
import { summarizeAccess } from "@/lib/billing/access"
import { findProCredit } from "@/lib/billing/credit"
import { canCheckout, stripeLiveMode } from "@/lib/billing/stripe"
import { OPEN_SUBSCRIPTION_STATUSES } from "@/lib/billing/subscription"
import { isDemoUser } from "@/lib/demo"

/** Everything the packs, pricing and billing screens need to know about the signed-in user. */
export async function getBilling(user: User) {
  const supabase = await createClient()
  const livemode = stripeLiveMode()
  const [profile, entitlements, subscriptions, purchases] = await Promise.all([
    supabase.from("profiles").select("is_admin").eq("id", user.id).maybeSingle(),
    supabase.from("entitlements").select("pack_id, edition, expires_at").eq("user_id", user.id),
    supabase
      .from("subscriptions")
      .select("status, billing_interval, current_period_end, cancels_at")
      .eq("user_id", user.id)
      .eq("livemode", livemode ?? true)
      .in("status", OPEN_SUBSCRIPTION_STATUSES)
      .order("created_at", { ascending: false })
      .limit(1),
    supabase
      .from("pack_purchases")
      .select("id, pack_id, amount_cents, status, credit_used_at, purchased_at")
      .eq("user_id", user.id)
      .eq("livemode", livemode ?? true),
  ])
  for (const { error } of [profile, entitlements, subscriptions, purchases]) if (error) throw error

  const isDemo = isDemoUser(user)
  return {
    ...summarizeAccess(entitlements.data ?? []),
    isDemo,
    subscription: subscriptions.data?.[0] ?? null,
    credit: findProCredit(purchases.data ?? []),
    canBuy: !isDemo && canCheckout(profile.data?.is_admin ?? false),
    isTestMode: livemode === false,
  }
}
