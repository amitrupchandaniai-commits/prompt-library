import type { AIProvider } from "@/lib/ai/types"
import { AIOutputError } from "@/lib/ai/types"
import type { logAiUsage } from "@/lib/ai/usage"
import { GradeSchema, type TestCaseInput } from "@/lib/validations/prompt-tests"
import { GRADER_MAX_TOKENS, TEST_MAX_TOKENS } from "./cost"
import { buildGraderPrompt, buildTestPrompt, GRADER_SYSTEM } from "./prompts"

export type CaseOutcome = {
  output: string | null
  score: number | null
  reason: string | null
  error: string | null
  costUsd: number
  latencyMs: number
}

/**
 * Runs one test case: the tested model answers, then the grader scores it.
 * Both calls are logged to ai_usage_log. Never throws — a case that can't be
 * scored comes back with `error` set and a null score, never a made-up one.
 */
export async function runTestCase(opts: {
  /** Null for a run that belongs to no user (the pack test script). */
  userId: string | null
  promptId?: string
  promptText: string
  testCase: TestCaseInput
  provider: AIProvider
  grader: AIProvider
  log: typeof logAiUsage
}): Promise<CaseOutcome> {
  const { userId, promptId, promptText, testCase, provider, grader, log } = opts
  const sentPrompt = buildTestPrompt(promptText, testCase)
  const outcome: CaseOutcome = { output: null, score: null, reason: null, error: null, costUsd: 0, latencyMs: 0 }

  const logFailure = async (feature: string, failed: AIProvider, err: unknown) => {
    const usage = err instanceof AIOutputError ? err.usage : { inputTokens: 0, outputTokens: 0, latencyMs: 0 }
    outcome.costUsd += await log({
      userId,
      promptId,
      feature,
      provider: failed.name,
      model: failed.model,
      ...usage,
      error: err instanceof Error ? err.message : "Unknown error",
    })
  }

  try {
    const answer = await provider.generateText({ prompt: sentPrompt, maxTokens: TEST_MAX_TOKENS, effort: "medium" })
    outcome.latencyMs = answer.latencyMs
    outcome.output = answer.text
    outcome.costUsd += await log({
      userId,
      promptId,
      feature: "prompt_test",
      provider: answer.provider,
      model: answer.model,
      inputTokens: answer.inputTokens,
      outputTokens: answer.outputTokens,
      latencyMs: answer.latencyMs,
    })
    if (answer.stopReason === "refusal") {
      return { ...outcome, error: "The model declined to answer, so this case wasn't scored." }
    }
    if (answer.stopReason === "max_tokens") {
      return { ...outcome, error: "The answer hit the length limit and was cut off, so it wasn't scored." }
    }
  } catch (err) {
    await logFailure("prompt_test", provider, err)
    return { ...outcome, error: "The model couldn't be reached. Please try again." }
  }

  if (!outcome.output?.trim()) {
    return { ...outcome, score: 0, reason: "The model returned an empty answer." }
  }

  try {
    const grade = await grader.generateStructured({
      system: GRADER_SYSTEM,
      prompt: buildGraderPrompt(sentPrompt, outcome.output, testCase),
      schema: GradeSchema,
      schemaName: "prompt_test_grade",
      maxTokens: GRADER_MAX_TOKENS,
      effort: "low",
    })
    outcome.costUsd += await log({
      userId,
      promptId,
      feature: "prompt_test_grader",
      provider: grade.provider,
      model: grade.model,
      inputTokens: grade.inputTokens,
      outputTokens: grade.outputTokens,
      latencyMs: grade.latencyMs,
    })
    return { ...outcome, score: grade.data.score, reason: grade.data.reason }
  } catch (err) {
    await logFailure("prompt_test_grader", grader, err)
    return { ...outcome, error: "The grader couldn't score this answer. Please try again." }
  }
}

/** Runs `worker` over `items`, at most `limit` at a time. */
export async function forEachLimited<T>(items: T[], limit: number, worker: (item: T) => Promise<void>): Promise<void> {
  const queue = [...items]
  await Promise.all(
    Array.from({ length: Math.min(limit, queue.length) }, async () => {
      for (let item = queue.shift(); item !== undefined; item = queue.shift()) await worker(item)
    })
  )
}
