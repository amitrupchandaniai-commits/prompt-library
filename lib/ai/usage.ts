import { createServiceClient } from "@/lib/supabase/service"
import { estimateCostUsd } from "./pricing"
import type { AIProviderName } from "./types"

/**
 * Every AI call logs here before its result is trusted (docs/AI_COST_CONTROL.md) —
 * this is a thin, mandatory side effect, not an afterthought bolted onto each feature.
 * Best-effort: a logging failure must never take down the feature that triggered it.
 *
 * Always writes through the service-role client: ai_usage_log is server-write
 * only (migration 0020). Users can read their own rows but can never insert,
 * update or delete them, because the AI limits (lib/ai/limits.ts) are
 * computed from this table and a client-written row (e.g. a negative cost)
 * would let a user bypass it. Works the same from a Next.js request and from a
 * Trigger.dev job, since neither needs a user session to log.
 */
export async function logAiUsage(entry: {
  userId: string | null
  feature: string
  provider: AIProviderName
  model: string
  inputTokens: number
  outputTokens: number
  latencyMs: number
  error?: string
  researchRunId?: string | null
  /** The library prompt the call was for, so its page can show what each model costs. */
  promptId?: string | null
}) {
  try {
    const costUsd = Math.max(0, estimateCostUsd(entry.model, entry.inputTokens, entry.outputTokens))
    const supabase = createServiceClient()

    const { error } = await supabase.from("ai_usage_log").insert({
      user_id: entry.userId,
      feature: entry.feature,
      provider: entry.provider,
      model: entry.model,
      input_tokens: Math.max(0, entry.inputTokens),
      output_tokens: Math.max(0, entry.outputTokens),
      latency_ms: Math.max(0, entry.latencyMs),
      cost_usd: costUsd,
      error: entry.error ?? null,
      research_run_id: entry.researchRunId ?? null,
      prompt_id: entry.promptId ?? null,
    })

    if (error) console.error("logAiUsage: insert failed", error)
    return costUsd
  } catch (err) {
    console.error("logAiUsage: unexpected error", err)
    return 0
  }
}
