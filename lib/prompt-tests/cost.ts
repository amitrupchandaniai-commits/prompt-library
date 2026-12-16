import { estimateCostUsd } from "@/lib/ai/pricing"
import { GRADER_MODEL, type TestCaseInput } from "@/lib/validations/prompt-tests"
import { buildGraderPrompt, buildTestPrompt, GRADER_SYSTEM } from "./prompts"

/** Includes thinking tokens, which count towards a model's output limit. */
export const TEST_MAX_TOKENS = 4096
export const GRADER_MAX_TOKENS = 2048

/** Request wrapping and the grader's JSON schema, on top of the visible text. */
const OVERHEAD_TOKENS = 400

/**
 * Deliberately high token guess. Claude averages a bit over 3 characters per
 * token in English but far fewer in Arabic and similar scripts; counting UTF-8
 * bytes covers both, so the "maximum cost" shown really is an upper limit.
 */
export function upperBoundTokens(text: string): number {
  return Math.ceil(new TextEncoder().encode(text).length / 2.5)
}

/** The most a run can cost: every answer and every grading using its full output limit. */
export function maxRunCostUsd(model: string, promptText: string, cases: TestCaseInput[]): number {
  return cases.reduce((total, testCase) => {
    const sentPrompt = buildTestPrompt(promptText, testCase)
    const testInput = upperBoundTokens(sentPrompt) + OVERHEAD_TOKENS
    const graderInput =
      upperBoundTokens(GRADER_SYSTEM + buildGraderPrompt(sentPrompt, "", testCase)) + TEST_MAX_TOKENS + OVERHEAD_TOKENS
    return (
      total +
      estimateCostUsd(model, testInput, TEST_MAX_TOKENS) +
      estimateCostUsd(GRADER_MODEL, graderInput, GRADER_MAX_TOKENS)
    )
  }, 0)
}
