import "server-only"
import type { User } from "@supabase/supabase-js"
import { isDemoUser } from "@/lib/demo"
import { createServiceClient } from "@/lib/supabase/service"
import { AIOutputError } from "./types"

/**
 * AI limits (docs/AI_COST_CONTROL.md §3). One button press is one run. A run
 * is reserved in the database with the most it could cost before any AI call is
 * made, so parallel presses can't slip past a limit. Everything here fails
 * closed: if the limits can't be checked, nothing runs.
 */
export const FREE_MONTHLY_RUNS = 5
/** Stops five of the most expensive runs from costing far more than five typical ones. */
export const FREE_MONTHLY_CAP_USD = 0.5
export const PRO_MONTHLY_CAP_USD = 3
/** The demo account is shared with strangers, so it has a small daily budget instead. */
export const DEMO_DAILY_CAP_USD = 0.25
const DEFAULT_SITE_DAILY_CAP_USD = 5

export type AiPlan = "free" | "pro" | "demo"
type LimitedUser = Pick<User, "id" | "email" | "app_metadata">

export type AiLimits = { plan: AiPlan; runLimit: number | null; capUsd: number; since: Date; period: "day" | "month" }

/** SITE_DAILY_AI_CAP_USD, or the default if it's missing or not a number. 0 switches AI off. */
export function siteDailyCapUsd(): number {
  const raw = process.env.SITE_DAILY_AI_CAP_USD?.trim()
  const value = raw ? Number(raw) : NaN
  return Number.isFinite(value) && value >= 0 ? value : DEFAULT_SITE_DAILY_CAP_USD
}

export function limitsFor(plan: AiPlan, now = new Date()): AiLimits {
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))
  if (plan === "demo") {
    const dayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
    return { plan, runLimit: null, capUsd: DEMO_DAILY_CAP_USD, since: dayStart, period: "day" }
  }
  return plan === "pro"
    ? { plan, runLimit: null, capUsd: PRO_MONTHLY_CAP_USD, since: monthStart, period: "month" }
    : { plan, runLimit: FREE_MONTHLY_RUNS, capUsd: FREE_MONTHLY_CAP_USD, since: monthStart, period: "month" }
}

async function planFor(user: LimitedUser): Promise<AiPlan> {
  if (isDemoUser(user)) return "demo"
  const { data, error } = await createServiceClient()
    .from("entitlements")
    .select("id")
    .eq("user_id", user.id)
    .is("pack_id", null)
    .gt("expires_at", new Date().toISOString())
    .limit(1)
  if (error) throw error
  return data.length > 0 ? "pro" : "free"
}

/** What the user has used so far, for showing next to their plan. Null if it can't be read. */
export async function getAiUsage(user: LimitedUser): Promise<(AiLimits & { runs: number; spentUsd: number }) | null> {
  try {
    const limits = limitsFor(await planFor(user))
    const { data, error } = await createServiceClient()
      .rpc("ai_usage_since", { p_user_id: user.id, p_since: limits.since.toISOString() })
      .single()
    if (error) throw error
    return { ...limits, runs: Number(data.runs), spentUsd: Number(data.spent_usd) }
  } catch (err) {
    console.error("getAiUsage failed", err)
    return null
  }
}

const UNAVAILABLE = "AI is unavailable right now because usage limits couldn't be checked. Please try again shortly."
const SITE_CAP_REACHED = "AI has reached its daily limit for the whole site. Please try again tomorrow."

function limitMessage(reason: string, leftUsd: number, maxCostUsd: number, limits: AiLimits): string {
  if (reason === "run_limit") {
    return `You've used all ${limits.runLimit} of this month's free AI runs. Upgrade to Pro for more, or try again next month.`
  }
  if (reason !== "user_cap") return SITE_CAP_REACHED

  const [when, next] = limits.period === "day" ? ["today's", "tomorrow"] : ["this month's", "next month"]
  const upgrade = limits.plan === "free" ? " Upgrade to Pro for more, or" : " Please"
  if (leftUsd <= 0) return `You've reached ${when} AI usage limit.${upgrade} try again ${next}.`
  return `This could cost up to $${maxCostUsd.toFixed(2)}, but you have $${leftUsd.toFixed(2)} of ${when} AI limit left. Use fewer or cheaper models, less text or fewer test cases.`
}

export type AiRun = { runId: string; error?: undefined } | { runId?: undefined; error: string }

async function reserve(user: LimitedUser, feature: string, maxCostUsd: number, limits: AiLimits | null): Promise<AiRun> {
  const { data, error } = await createServiceClient().rpc("reserve_ai_run", {
    p_user_id: user.id,
    p_feature: feature,
    p_max_cost: maxCostUsd,
    p_run_limit: limits?.runLimit ?? null,
    p_user_cap: limits?.capUsd ?? null,
    p_user_since: limits?.since.toISOString() ?? null,
    p_site_cap: siteDailyCapUsd(),
  })
  if (error) throw error
  const result = data as { run_id?: string; reason?: string; left_usd?: number } | null
  if (result?.run_id) return { runId: result.run_id }
  if (!result?.reason) throw new Error("reserve_ai_run returned nothing")
  return { error: limits ? limitMessage(result.reason, Number(result.left_usd ?? 0), maxCostUsd, limits) : SITE_CAP_REACHED }
}

/** Reserves a run for a user feature. Call finishAiRun() when it's over, whatever happened. */
export async function startAiRun(user: LimitedUser, feature: string, maxCostUsd: number): Promise<AiRun> {
  try {
    return await reserve(user, feature, maxCostUsd, limitsFor(await planFor(user)))
  } catch (err) {
    console.error("startAiRun failed", err)
    return { error: UNAVAILABLE }
  }
}

/** For Prompt Scout: checks only the site-wide cap and doesn't use up the admin's own allowance. */
export async function startSiteAiRun(user: LimitedUser, feature: string, maxCostUsd: number): Promise<AiRun> {
  try {
    return await reserve(user, feature, maxCostUsd, null)
  } catch (err) {
    console.error("startSiteAiRun failed", err)
    return { error: UNAVAILABLE }
  }
}

/**
 * Ends a run. One that gave the user nothing isn't counted as a run, though
 * anything it spent stays in ai_usage_log and counts toward the dollar limits.
 */
export async function finishAiRun(runId: string, gaveResult: boolean): Promise<void> {
  try {
    const runs = createServiceClient().from("ai_runs")
    const { error } = gaveResult
      ? await runs.update({ finished_at: new Date().toISOString() }).eq("id", runId)
      : await runs.delete().eq("id", runId)
    if (error) throw error
  } catch (err) {
    // The reservation lapses by itself after 15 minutes.
    console.error("finishAiRun failed", runId, err)
  }
}

/** Tokens to log for a failed call: a call with an unusable answer is still billed. */
export function failedCallUsage(err: unknown) {
  return err instanceof AIOutputError ? err.usage : { inputTokens: 0, outputTokens: 0, latencyMs: 0 }
}
