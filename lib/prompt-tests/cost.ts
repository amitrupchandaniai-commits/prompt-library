import { estimateCostUsd } from "@/lib/ai/pricing"
import { upperBoundTokens } from "@/lib/costs/estimate"
import { GRADER_MODEL, type TestCaseInput } from "@/lib/validations/prompt-tests"
import { buildGraderPrompt, buildTestPrompt, GRADER_SYSTEM } from "./prompts"

/** Includes thinking tokens, which count towards a model's output limit. */
export const TEST_MAX_TOKENS = 4096
export const GRADER_MAX_TOKENS = 2048

/** Request wrapping and the grader's JSON schema, on top of the visible text. */
export const OVERHEAD_TOKENS = 400

/** The most a run can cost: every answer and every grading using its full output limit. */
export function maxRunCostUsd(
  model: string,
  promptText: string,
  cases: TestCaseInput[],
  maxTokens = TEST_MAX_TOKENS
): number {
  return cases.reduce((total, testCase) => {
    const sentPrompt = buildTestPrompt(promptText, testCase)
    const testInput = upperBoundTokens(sentPrompt) + OVERHEAD_TOKENS
    const graderInput =
      upperBoundTokens(GRADER_SYSTEM + buildGraderPrompt(sentPrompt, "", testCase)) + maxTokens + OVERHEAD_TOKENS
    return (
      total +
      estimateCostUsd(model, testInput, maxTokens) +
      estimateCostUsd(GRADER_MODEL, graderInput, GRADER_MAX_TOKENS)
    )
  }, 0)
}
