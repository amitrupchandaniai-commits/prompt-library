import { estimateCostUsd } from "@/lib/ai/pricing"
import { upperBoundTokens } from "@/lib/costs/estimate"
import { GRADER_MAX_TOKENS, OVERHEAD_TOKENS, TEST_MAX_TOKENS } from "@/lib/prompt-tests/cost"
import { buildGraderPrompt, GRADER_SYSTEM } from "@/lib/prompt-tests/prompts"
import { GRADER_MODEL, type TestCaseInput } from "@/lib/validations/prompt-tests"
import type { ChainInput } from "@/lib/validations/chains"
import { countVariable } from "@/lib/variables"
import { buildStepPrompt, describeForGrader, type ChainStep } from "./chain"

/** A previous answer can be as long as the output limit, and goes in once for each time its variable appears. */
function previousAnswerTokens(step: ChainStep, index: number): number {
  if (index === 0) return 0
  return TEST_MAX_TOKENS * (step.inputVariable ? Math.max(1, countVariable(step.promptText, step.inputVariable)) : 1)
}

/** The most one run of the chain can cost: every step using its full output limit. */
export function maxChainCostUsd(model: string, steps: ChainStep[], input: ChainInput): number {
  return steps.reduce((total, step, i) => {
    const inputTokens =
      upperBoundTokens(buildStepPrompt(step, i, input, "")) + previousAnswerTokens(step, i) + OVERHEAD_TOKENS
    return total + estimateCostUsd(model, inputTokens, TEST_MAX_TOKENS)
  }, 0)
}

/** The most a test run can cost: the whole chain plus one grading, for every test case. */
export function maxChainTestCostUsd(model: string, steps: ChainStep[], cases: TestCaseInput[]): number {
  const last = steps.length - 1
  if (last < 0) return 0
  return cases.reduce((total, testCase) => {
    const asked = describeForGrader(steps.length, testCase, buildStepPrompt(steps[last], last, testCase, ""))
    const graderInput =
      upperBoundTokens(GRADER_SYSTEM + buildGraderPrompt(asked, "", testCase)) +
      previousAnswerTokens(steps[last], last) +
      TEST_MAX_TOKENS +
      OVERHEAD_TOKENS
    return total + maxChainCostUsd(model, steps, testCase) + estimateCostUsd(GRADER_MODEL, graderInput, GRADER_MAX_TOKENS)
  }, 0)
}
