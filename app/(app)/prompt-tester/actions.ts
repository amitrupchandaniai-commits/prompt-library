"use server"

import { requireSession } from "@/lib/dal"
import { createClient } from "@/lib/supabase/server"
import { getAIProvider } from "@/lib/ai"
import { recordPromptUse } from "@/lib/api/uses"
import { logAiUsage } from "@/lib/ai/usage"
import { failedCallUsage, finishAiRun, startAiRun } from "@/lib/ai/limits"
import { estimateMaxCostUsd } from "@/lib/costs/estimate"
import { AVAILABLE_MODELS, TesterInputSchema, TESTER_MAX_TOKENS } from "@/lib/validations/prompt-tester"

export type TestResult = {
  provider: string
  model: string
  text?: string
  /** Set when there is an answer but it is incomplete. */
  note?: string
  error?: string
  inputTokens: number
  outputTokens: number
  cost: number
  latencyMs: number
}

/** Returns { error } rather than throwing: Next.js hides thrown messages in production. */
export async function runPromptTest(
  promptText: string,
  models: string[],
  promptId?: string
): Promise<{ results: TestResult[]; error?: undefined } | { results?: undefined; error: string }> {
  const user = await requireSession()
  const parsed = TesterInputSchema.safeParse({ promptText, models })
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the prompt and try again." }

  const ownPromptId = promptId ? await findOwnPrompt(user.id, promptId) : null

  const maxCost = parsed.data.models.reduce(
    (sum, model) => sum + estimateMaxCostUsd(model, parsed.data.promptText, TESTER_MAX_TOKENS),
    0
  )
  const run = await startAiRun(user, "prompt_tester", maxCost)
  if (run.error !== undefined) return { error: run.error }

  const selections = AVAILABLE_MODELS.filter((m) => parsed.data.models.includes(m.model))

  const outcomes = await Promise.allSettled(
    selections.map(async (selection) => {
      const provider = getAIProvider(selection.provider, selection.model)
      const result = await provider.generateText({
        prompt: parsed.data.promptText,
        maxTokens: TESTER_MAX_TOKENS,
        effort: "medium",
      })

      const cost = await logAiUsage({
        userId: user.id,
        promptId: ownPromptId,
        feature: "prompt_tester",
        provider: result.provider,
        model: result.model,
        inputTokens: result.inputTokens,
        outputTokens: result.outputTokens,
        latencyMs: result.latencyMs,
      })

      return {
        provider: selection.provider,
        model: selection.model,
        text: result.text,
        note:
          result.stopReason === "max_tokens"
            ? "The answer hit the length limit and was cut off."
            : result.stopReason === "refusal"
              ? "The model declined to answer."
              : undefined,
        inputTokens: result.inputTokens,
        outputTokens: result.outputTokens,
        cost,
        latencyMs: result.latencyMs,
      } satisfies TestResult
    })
  )

  const results = await Promise.all(
    outcomes.map(async (outcome, i) => {
      const selection = selections[i]
      if (outcome.status === "fulfilled") return outcome.value

      const message = outcome.reason instanceof Error ? outcome.reason.message : "Unknown error"
      await logAiUsage({
        userId: user.id,
        promptId: ownPromptId,
        feature: "prompt_tester",
        provider: selection.provider,
        model: selection.model,
        ...failedCallUsage(outcome.reason),
        error: message,
      })

      return {
        provider: selection.provider,
        model: selection.model,
        error: message,
        inputTokens: 0,
        outputTokens: 0,
        cost: 0,
        latencyMs: 0,
      } satisfies TestResult
    })
  )
  const answered = outcomes.some((o) => o.status === "fulfilled")
  await finishAiRun(run.runId, answered)
  if (answered && ownPromptId) await recordPromptUse(user.id, `prompt:${ownPromptId}`, "run")
  return { results }
}

/** The id if this is one of the user's own prompts, otherwise null. */
async function findOwnPrompt(userId: string, promptId: string): Promise<string | null> {
  const supabase = await createClient()
  const { data } = await supabase.from("prompts").select("id").eq("id", promptId).eq("user_id", userId).maybeSingle()
  return data?.id ?? null
}

/** Merges newly-tested model ids into a library prompt's tested_models column (deduped). */
export async function recordTestedModels(promptId: string, models: string[]): Promise<void> {
  const user = await requireSession()
  const supabase = await createClient()

  const { data: existing } = await supabase
    .from("prompts")
    .select("tested_models")
    .eq("id", promptId)
    .eq("user_id", user.id)
    .single()

  if (!existing) return

  const merged = [...new Set([...existing.tested_models, ...models])]
  await supabase
    .from("prompts")
    .update({ tested_models: merged })
    .eq("id", promptId)
    .eq("user_id", user.id)
}
