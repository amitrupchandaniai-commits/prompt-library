import "server-only"
import type { SupabaseClient, User } from "@supabase/supabase-js"
import type { Database } from "@/types/database.types"
import { isDemoUser } from "@/lib/demo"

/**
 * A soft per-user daily spend cap, not a hard multi-tenant billing limit — this
 * app has a handful of users today. Reusing ai_usage_log (already logged on
 * every AI call, see lib/ai/usage.ts) means no new schema or background job is
 * needed to enforce it. If/when real paid plans exist, this constant becomes
 * a per-plan lookup instead of a single value — not built now, just not ruled out.
 */
export const DAILY_AI_COST_CAP_USD = 2

/** The public demo account is shared with strangers, so it gets a much smaller budget. */
export const DEMO_DAILY_AI_COST_CAP_USD = 0.25

export const DAILY_CAP_MESSAGE = "You've reached today's AI usage limit. Please try again tomorrow."

export function dailyAiCapFor(user: Pick<User, "email" | "app_metadata">): number {
  return isDemoUser(user) ? DEMO_DAILY_AI_COST_CAP_USD : DAILY_AI_COST_CAP_USD
}

/**
 * What the user can still spend on AI today, in USD.
 *
 * Fails open for normal users: a logging/query error here should never block a
 * feature that would otherwise work, since ai_usage_log is inherently
 * best-effort (see logAiUsage's own comment). The demo account fails closed,
 * since it's the one account a stranger controls.
 */
export async function remainingDailyAiBudgetUsd(
  supabase: SupabaseClient<Database>,
  user: Pick<User, "id" | "email" | "app_metadata">
): Promise<number> {
  const startOfDayUtc = new Date()
  startOfDayUtc.setUTCHours(0, 0, 0, 0)

  const { data, error } = await supabase
    .from("ai_usage_log")
    .select("cost_usd")
    .eq("user_id", user.id)
    .gte("created_at", startOfDayUtc.toISOString())

  if (error) {
    console.error("remainingDailyAiBudgetUsd: query failed", error)
    return isDemoUser(user) ? 0 : dailyAiCapFor(user)
  }

  // Negative rows are rejected by a CHECK constraint (migration 0020); clamping
  // here too means a stray one could never lower the running total anyway.
  const spentUsd = (data ?? []).reduce((sum, row) => sum + Math.max(0, Number(row.cost_usd ?? 0)), 0)
  return Math.max(0, dailyAiCapFor(user) - spentUsd)
}

export async function isUnderDailyAiCap(
  supabase: SupabaseClient<Database>,
  user: Pick<User, "id" | "email" | "app_metadata">
): Promise<boolean> {
  return (await remainingDailyAiBudgetUsd(supabase, user)) > 0
}
