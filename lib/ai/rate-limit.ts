import "server-only"
import type { SupabaseClient } from "@supabase/supabase-js"
import type { Database } from "@/types/database.types"

/**
 * A soft per-user daily spend cap, not a hard multi-tenant billing limit — this
 * app has a handful of users today. Reusing ai_usage_log (already logged on
 * every AI call, see lib/ai/usage.ts) means no new schema or background job is
 * needed to enforce it. If/when real paid plans exist, this constant becomes
 * a per-plan lookup instead of a single value — not built now, just not ruled out.
 */
export const DAILY_AI_COST_CAP_USD = 2

export const DAILY_CAP_MESSAGE = "You've reached today's AI usage limit. Please try again tomorrow."

/**
 * Fails open: a logging/query error here should never block a feature that
 * would otherwise work, since ai_usage_log is inherently best-effort (see
 * logAiUsage's own comment) and this cap is a courtesy, not a security boundary.
 */
export async function isUnderDailyAiCap(
  supabase: SupabaseClient<Database>,
  userId: string
): Promise<boolean> {
  const startOfDayUtc = new Date()
  startOfDayUtc.setUTCHours(0, 0, 0, 0)

  const { data, error } = await supabase
    .from("ai_usage_log")
    .select("cost_usd")
    .eq("user_id", userId)
    .gte("created_at", startOfDayUtc.toISOString())

  if (error) {
    console.error("isUnderDailyAiCap: query failed", error)
    return true
  }

  const spentUsd = (data ?? []).reduce((sum, row) => sum + (row.cost_usd ?? 0), 0)
  return spentUsd < DAILY_AI_COST_CAP_USD
}
