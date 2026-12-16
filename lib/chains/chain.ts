import { buildTestPrompt } from "@/lib/prompt-tests/prompts"
import { MIN_CHAIN_STEPS, type ChainInput } from "@/lib/validations/chains"
import { countVariable, detectVariables } from "@/lib/variables"

export type ChainStep = {
  /** Null when the prompt has been deleted since. */
  promptId: string | null
  promptVersionId: string | null
  versionNumber: number
  title: string
  promptText: string
  /** The {{VARIABLE}} the previous answer fills. Null: it's added after the prompt. */
  inputVariable: string | null
}

/** Values the user has to give: every variable except those a previous answer fills. */
export function chainVariables(steps: Pick<ChainStep, "promptText" | "inputVariable">[]): string[] {
  return [
    ...new Set(steps.flatMap((step) => detectVariables(step.promptText).filter((name) => name !== step.inputVariable))),
  ]
}

export function missingChainValues(steps: ChainStep[], input: Pick<ChainInput, "inputValues">): string[] {
  return chainVariables(steps).filter((name) => !input.inputValues[name]?.trim())
}

/** Why the chain can't run as it stands, or null. Prompts can change or go after it was saved. */
export function chainProblem(steps: ChainStep[]): string | null {
  if (steps.length < MIN_CHAIN_STEPS) return `A chain needs at least ${MIN_CHAIN_STEPS} steps.`
  for (const [i, step] of steps.entries()) {
    if (!step.promptId || !step.promptVersionId) {
      return `The prompt in step ${i + 1} was deleted. Edit the chain to choose another.`
    }
    if (step.inputVariable && countVariable(step.promptText, step.inputVariable) === 0) {
      return `"${step.title}" in step ${i + 1} no longer has {{${step.inputVariable}}}. Edit the chain to choose where the previous answer goes.`
    }
  }
  return null
}

/** The exact text sent for one step. `previous` is the answer before it, unused for the first step. */
export function buildStepPrompt(step: ChainStep, index: number, input: ChainInput, previous: string): string {
  if (index === 0) return buildTestPrompt(step.promptText, input)
  return step.inputVariable
    ? buildTestPrompt(step.promptText, {
        inputValues: { ...input.inputValues, [step.inputVariable]: previous },
        inputText: "",
      })
    : buildTestPrompt(step.promptText, { inputValues: input.inputValues, inputText: previous })
}

/** What the grader is told was asked: where the chain started, and the prompt that gave the final answer. */
export function describeForGrader(stepCount: number, input: ChainInput, finalPrompt: string): string {
  const given = Object.entries(input.inputValues).map(([name, value]) => `${name}: ${value}`)
  if (input.inputText) given.push(input.inputText)
  return `The answer is the final result of ${stepCount} linked prompts.\n\nWhat the first step was given:\n${
    given.join("\n") || "(nothing)"
  }\n\nThe last prompt, which includes the answer before it:\n${finalPrompt}`
}

export type ChainSnapshot = {
  promptId: string | null
  promptVersionId: string | null
  versionNumber: number
  inputVariable: string | null
}[]

/** What makes one version of a chain different from another. Saved with every test run. */
export function chainSnapshot(steps: ChainStep[]): ChainSnapshot {
  return steps.map(({ promptId, promptVersionId, versionNumber, inputVariable }) => ({
    promptId,
    promptVersionId,
    versionNumber,
    inputVariable,
  }))
}

const key = (snapshot: ChainSnapshot) =>
  JSON.stringify(snapshot.map((s) => [s.promptId, s.promptVersionId, s.versionNumber, s.inputVariable]))

/** The version the chain is at now. The database numbers test runs by the same rule (migration 0028). */
export function currentChainVersion(
  steps: ChainStep[],
  latest: { versionNumber: number; steps: ChainSnapshot } | undefined
): number {
  if (!latest) return 1
  return key(chainSnapshot(steps)) === key(latest.steps) ? latest.versionNumber : latest.versionNumber + 1
}
