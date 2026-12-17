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

type CallOptions = {
  /** Null for a run that belongs to no user (the pack test script). */
  userId: string | null
  promptId?: string
  feature: string
  log: typeof logAiUsage
}

/** Logs a failed call, with the tokens it used if it was billed, and returns its cost. */
function logFailure({ userId, promptId, feature, log }: CallOptions, failed: AIProvider, err: unknown): Promise<number> {
  const usage = err instanceof AIOutputError ? err.usage : { inputTokens: 0, outputTokens: 0, latencyMs: 0 }
  return log({
    userId,
    promptId,
    feature,
    provider: failed.name,
    model: failed.model,
    ...usage,
    error: err instanceof Error ? err.message : "Unknown error",
  })
}

export type Answer = {
  text: string | null
  /** Why the answer can't be used as it is. "failed": there is no answer. */
  problem: "failed" | "refusal" | "max_tokens" | null
  costUsd: number
  latencyMs: number
}

/** Sends one prompt to the model being tested and logs the call. Never throws. */
export async function askModel(
  opts: CallOptions & { prompt: string; provider: AIProvider; maxTokens?: number }
): Promise<Answer> {
  const { userId, promptId, feature, log, prompt, provider, maxTokens = TEST_MAX_TOKENS } = opts
  try {
    const answer = await provider.generateText({ prompt, maxTokens, effort: "medium" })
    const costUsd = await log({
      userId,
      promptId,
      feature,
      provider: answer.provider,
      model: answer.model,
      inputTokens: answer.inputTokens,
      outputTokens: answer.outputTokens,
      latencyMs: answer.latencyMs,
    })
    return {
      text: answer.text,
      problem: answer.stopReason === "complete" ? null : answer.stopReason,
      costUsd,
      latencyMs: answer.latencyMs,
    }
  } catch (err) {
    return { text: null, problem: "failed", costUsd: await logFailure(opts, provider, err), latencyMs: 0 }
  }
}

/** Scores an answer against a test case's checklist and logs the call. Never throws. */
export async function gradeAnswer(
  opts: CallOptions & { sentPrompt: string; output: string; testCase: TestCaseInput; grader: AIProvider }
): Promise<Pick<CaseOutcome, "score" | "reason" | "error" | "costUsd">> {
  const { userId, promptId, feature, log, sentPrompt, output, testCase, grader } = opts
  try {
    const grade = await grader.generateStructured({
      system: GRADER_SYSTEM,
      prompt: buildGraderPrompt(sentPrompt, output, testCase),
      schema: GradeSchema,
      schemaName: "prompt_test_grade",
      maxTokens: GRADER_MAX_TOKENS,
      effort: "low",
    })
    const costUsd = await log({
      userId,
      promptId,
      feature,
      provider: grade.provider,
      model: grade.model,
      inputTokens: grade.inputTokens,
      outputTokens: grade.outputTokens,
      latencyMs: grade.latencyMs,
    })
    return { score: grade.data.score, reason: grade.data.reason, error: null, costUsd }
  } catch (err) {
    return {
      score: null,
      reason: null,
      error: "The grader couldn't score this answer. Please try again.",
      costUsd: await logFailure(opts, grader, err),
    }
  }
}

const NOT_SCORED = {
  failed: "The model couldn't be reached. Please try again.",
  refusal: "The model declined to answer, so this case wasn't scored.",
  max_tokens: "The answer hit the length limit and was cut off, so it wasn't scored.",
} as const

/**
 * Runs one test case: the tested model answers, then the grader scores it.
 * Both calls are logged to ai_usage_log. Never throws — a case that can't be
 * scored comes back with `error` set and a null score, never a made-up one.
 */
export async function runTestCase(opts: {
  userId: string | null
  promptId?: string
  promptText: string
  testCase: TestCaseInput
  provider: AIProvider
  grader: AIProvider
  log: typeof logAiUsage
  /** The answer's output limit, thinking included. */
  maxTokens?: number
}): Promise<CaseOutcome> {
  const { userId, promptId, promptText, testCase, provider, grader, log, maxTokens } = opts
  const sentPrompt = buildTestPrompt(promptText, testCase)
  const answer = await askModel({ userId, promptId, feature: "prompt_test", log, prompt: sentPrompt, provider, maxTokens })
  const base = { output: answer.text, costUsd: answer.costUsd, latencyMs: answer.latencyMs }

  if (answer.problem) return { ...base, score: null, reason: null, error: NOT_SCORED[answer.problem] }
  if (!answer.text?.trim()) {
    return { ...base, score: 0, reason: "The model returned an empty answer.", error: null }
  }

  const grade = await gradeAnswer({
    userId,
    promptId,
    feature: "prompt_test_grader",
    log,
    sentPrompt,
    output: answer.text,
    testCase,
    grader,
  })
  return { ...base, ...grade, costUsd: answer.costUsd + grade.costUsd }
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
