import type { AIProvider } from "@/lib/ai/types"
import type { logAiUsage } from "@/lib/ai/usage"
import { askModel, gradeAnswer } from "@/lib/prompt-tests/run"
import type { ChainInput } from "@/lib/validations/chains"
import type { TestCaseInput } from "@/lib/validations/prompt-tests"
import { buildStepPrompt, describeForGrader, type ChainStep } from "./chain"

export type StepOutput = { title: string; output: string }

export type ChainOutcome = {
  /** Every step that answered, in order. */
  outputs: StepOutput[]
  /** Why the chain stopped early, or why its last answer is incomplete. */
  error: string | null
  /** The step whose answer was empty, which ends the chain. */
  emptyStep: number | null
  finalPrompt: string
  costUsd: number
  latencyMs: number
}

type RunOptions = {
  userId: string
  steps: ChainStep[]
  input: ChainInput
  provider: AIProvider
  feature: string
  log: typeof logAiUsage
}

/** Runs the steps in order, each on the answer before it, and stops at the first that fails. Never throws. */
export async function runChain({ userId, steps, input, provider, feature, log }: RunOptions): Promise<ChainOutcome> {
  const outcome: ChainOutcome = { outputs: [], error: null, emptyStep: null, finalPrompt: "", costUsd: 0, latencyMs: 0 }
  let previous = ""

  for (const [i, step] of steps.entries()) {
    outcome.finalPrompt = buildStepPrompt(step, i, input, previous)
    const answer = await askModel({
      userId,
      promptId: step.promptId ?? undefined,
      prompt: outcome.finalPrompt,
      provider,
      feature,
      log,
    })
    outcome.costUsd += answer.costUsd
    outcome.latencyMs += answer.latencyMs
    if (answer.text?.trim()) outcome.outputs.push({ title: step.title, output: answer.text })

    if (answer.problem === "failed") outcome.error = `Step ${i + 1}: the model couldn't be reached. Please try again.`
    else if (answer.problem === "refusal") outcome.error = `Step ${i + 1}: the model declined to answer.`
    else if (answer.problem === "max_tokens") {
      outcome.error = `Step ${i + 1}: the answer hit the length limit and was cut off.`
    } else if (!answer.text?.trim()) outcome.emptyStep = i + 1
    if (outcome.error || outcome.emptyStep) return outcome

    previous = answer.text ?? ""
  }
  return outcome
}

export type ChainCaseOutcome = {
  outputs: StepOutput[]
  score: number | null
  reason: string | null
  error: string | null
  costUsd: number
  latencyMs: number
}

/** Runs one test case through the whole chain and grades only the final answer. Never throws. */
export async function runChainTestCase(opts: {
  userId: string
  steps: ChainStep[]
  testCase: TestCaseInput
  provider: AIProvider
  grader: AIProvider
  log: typeof logAiUsage
}): Promise<ChainCaseOutcome> {
  const { userId, steps, testCase, provider, grader, log } = opts
  const chain = await runChain({ userId, steps, input: testCase, provider, feature: "prompt_chain_test", log })
  const base = { outputs: chain.outputs, costUsd: chain.costUsd, latencyMs: chain.latencyMs }

  if (chain.error) return { ...base, score: null, reason: null, error: `${chain.error} This case wasn't scored.` }
  if (chain.emptyStep) {
    return { ...base, score: 0, reason: `Step ${chain.emptyStep} returned an empty answer.`, error: null }
  }

  const grade = await gradeAnswer({
    userId,
    sentPrompt: describeForGrader(steps.length, testCase, chain.finalPrompt),
    output: chain.outputs[chain.outputs.length - 1].output,
    testCase,
    grader,
    feature: "prompt_chain_test_grader",
    log,
  })
  return { ...base, ...grade, costUsd: chain.costUsd + grade.costUsd }
}
