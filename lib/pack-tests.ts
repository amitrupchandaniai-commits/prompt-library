import { maxRunCostUsd } from "@/lib/prompt-tests/cost"
import { missingVariables } from "@/lib/prompt-tests/prompts"
import { forEachLimited, type CaseOutcome } from "@/lib/prompt-tests/run"
import type { TestCaseInput } from "@/lib/validations/prompt-tests"

/** The models every pack prompt is tried on. */
export const PACK_TEST_MODELS = ["claude-haiku-5-5", "claude-sonnet-5-5"] as const
export const PACK_TEST_BUDGET_USD = 3
/** Higher than in the app: thinking counts too, and a puzzle like a staff rota needs a lot of it. */
export const PACK_TEST_MAX_TOKENS = 16_000
const CONCURRENT_PROMPTS = 4

export type PackTestPrompt = {
  id: string
  title: string
  purpose: string | null
  prompt_text: string
  example_input: string | null
}

/** "PRODUCT = wallet; PRICE = $35." to { PRODUCT: "wallet", PRICE: "$35" }. */
export function parseExampleInput(text: string): Record<string, string> {
  const pairs = text
    .trim()
    .split(/;\s*(?=[A-Za-z0-9_]+\s*=)/)
    .flatMap((part) => {
      const match = part.match(/^\s*([A-Za-z0-9_]+)\s*=\s*([\s\S]*)$/)
      return match ? [[match[1].toUpperCase(), match[2].trim()] as const] : []
    })
  const last = pairs.length - 1
  // The full stop ends the whole list, not the last value.
  return Object.fromEntries(pairs.map(([name, value], i) => [name, i === last ? value.replace(/\.$/, "") : value]))
}

/**
 * True when the example describes its data ("60 pasted bank lines") instead of
 * giving it. A model can only guess at that, so the answer makes a poor example.
 */
export function describesMissingData(exampleInput: string | null): boolean {
  return /\bpasted\b/i.test(exampleInput ?? "")
}

/** Pack prompts have no checklist of their own, so they're all graded on the same points. */
export function packTestCase(prompt: PackTestPrompt): TestCaseInput {
  return {
    name: prompt.title,
    inputValues: parseExampleInput(prompt.example_input ?? ""),
    inputText: "",
    expectedPoints: [
      ...(prompt.purpose ? [`Does what the prompt is for: ${prompt.purpose}`] : []),
      "Delivers every part the prompt asks for",
      "Uses the specific details given in the prompt, not generic advice",
      "Can be used as it is, with little or no editing",
    ],
    bannedContent: ["Facts, names, numbers or claims presented as real that the prompt didn't give"],
    formatRules: ["Follows every length, count and layout instruction in the prompt"],
  }
}

/** Why this prompt can't be tested, or null if it can. */
export function untestableReason(prompt: PackTestPrompt): string | null {
  const missing = missingVariables(prompt.prompt_text, packTestCase(prompt))
  return missing.length > 0 ? `the example input has no value for ${missing.join(", ")}` : null
}

/** The most it can cost to try one prompt on every model, `runs` times each. */
export function maxPromptCostUsd(prompt: PackTestPrompt, runs = 1): number {
  const testCase = packTestCase(prompt)
  return (
    runs *
    PACK_TEST_MODELS.reduce(
      (sum, model) => sum + maxRunCostUsd(model, prompt.prompt_text, [testCase], PACK_TEST_MAX_TOKENS),
      0
    )
  )
}

/** "16, 17,19" to [16, 17, 19]. Null if any part isn't a whole number from 1 up. */
export function parsePositions(text: string): number[] | null {
  const parts = text.split(",").map((part) => part.trim())
  if (parts.length === 0 || parts.some((part) => !/^[1-9]\d*$/.test(part))) return null
  return [...new Set(parts.map(Number))]
}

/** `run` counts from 1. Left out when each model is tried once. */
export type ModelOutcome = { model: string; outcome: CaseOutcome; run?: number }
export type BestResult = { model: string; output: string; score: number }
/**
 * What is saved for one prompt. `scores` has each model's lowest score across
 * its runs (null if none of its runs was scored). `score` is the higher of
 * those, from `model`, and `output` is that model's best-scored answer.
 */
export type PackTestResult = BestResult & { scores: Record<string, number | null>; runs: number }

/** Highest score wins; a tie goes to the cheaper answer. Null if nothing was scored. */
export function pickBest(outcomes: ModelOutcome[]): BestResult | null {
  const scored = outcomes
    .filter(({ outcome }) => outcome.score !== null && outcome.output?.trim())
    .sort((a, b) => b.outcome.score! - a.outcome.score! || a.outcome.costUsd - b.outcome.costUsd)
  const best = scored[0]
  return best ? { model: best.model, output: best.outcome.output!, score: best.outcome.score! } : null
}

/**
 * A prompt is only as good as its worst run, so each model's score is its
 * lowest. The model with the higher lowest score is the best one (a tie goes
 * to the cheaper), and its best-scored answer is kept as the example. Null if
 * no run was scored.
 */
export function summarizeRuns(outcomes: ModelOutcome[], runs: number): PackTestResult | null {
  const scored = outcomes.filter(({ outcome }) => outcome.score !== null && outcome.output?.trim())
  const scores: Record<string, number | null> = {}
  for (const model of PACK_TEST_MODELS) {
    const own = scored.filter((o) => o.model === model).map((o) => o.outcome.score!)
    scores[model] = own.length > 0 ? Math.min(...own) : null
  }
  const costOf = (model: string) =>
    outcomes.filter((o) => o.model === model).reduce((sum, o) => sum + o.outcome.costUsd, 0)
  const model = PACK_TEST_MODELS.filter((m) => scores[m] !== null).sort(
    (a, b) => scores[b]! - scores[a]! || costOf(a) - costOf(b)
  )[0]
  if (!model) return null
  const example = pickBest(scored.filter((o) => o.model === model))!
  return { model, output: example.output, score: scores[model]!, scores, runs }
}

/** One JSON line per run of each model: its score, the grader's reason and the full answer. */
export function resultLines(prompt: PackTestPrompt, outcomes: ModelOutcome[], testedAt: string): string {
  return outcomes
    .map(({ model, outcome, run }) =>
      JSON.stringify({ testedAt, title: prompt.title, model, ...(run === undefined ? {} : { run }), ...outcome }) + "\n"
    )
    .join("")
}

export type PackTestSummary = { saved: number; unscored: string[]; notRun: string[]; spentUsd: number }

/**
 * Tries every prompt on every model, `runs` times each (once if left out), and
 * saves the result. A prompt only
 * starts if everything spent, everything still running and the most it could
 * cost itself all fit in the budget, so the total can't go over. If it doesn't
 * fit yet, it waits for a running prompt to finish: most cost far less than
 * their maximum.
 */
export async function runPackTests(opts: {
  prompts: PackTestPrompt[]
  budgetUsd: number
  runs?: number
  runModel: (prompt: PackTestPrompt, testCase: TestCaseInput, model: string) => Promise<CaseOutcome>
  save: (promptId: string, result: PackTestResult) => Promise<void>
  onResult?: (prompt: PackTestPrompt, outcomes: ModelOutcome[], spentUsd: number) => void
}): Promise<PackTestSummary> {
  const summary: PackTestSummary = { saved: 0, unscored: [], notRun: [], spentUsd: 0 }
  const runs = opts.runs ?? 1
  let reserved = 0
  let stopped = false
  let saveError: unknown
  const running = new Set<Promise<void>>()

  const testOne = async (prompt: PackTestPrompt, most: number) => {
    reserved += most
    const testCase = packTestCase(prompt)
    // The models run side by side; one model's runs go one after another.
    const perModel = await Promise.all(
      PACK_TEST_MODELS.map(async (model) => {
        const own: ModelOutcome[] = []
        for (let run = 1; run <= runs; run++) {
          own.push({ model, outcome: await opts.runModel(prompt, testCase, model), ...(runs > 1 ? { run } : {}) })
        }
        return own
      })
    )
    const outcomes = perModel.flat()
    reserved -= most
    summary.spentUsd += outcomes.reduce((sum, { outcome }) => sum + outcome.costUsd, 0)

    const result = summarizeRuns(outcomes, runs)
    if (result) {
      try {
        await opts.save(prompt.id, result)
        summary.saved += 1
      } catch (err) {
        // Answers that can't be saved are wasted money, so don't buy more.
        // Those already running still get their chance to be saved.
        stopped = true
        saveError = err
      }
    } else {
      summary.unscored.push(prompt.title)
    }
    opts.onResult?.(prompt, outcomes, summary.spentUsd)
  }

  await forEachLimited(opts.prompts, CONCURRENT_PROMPTS, async (prompt) => {
    const most = maxPromptCostUsd(prompt, runs)
    const fits = () => summary.spentUsd + reserved + most <= opts.budgetUsd
    while (!stopped && !fits() && running.size > 0) await Promise.race(running)
    if (stopped || !fits()) {
      stopped = true
      summary.notRun.push(prompt.title)
      return
    }
    const test = testOne(prompt, most)
    running.add(test)
    try {
      await test
    } finally {
      running.delete(test)
    }
  })
  if (saveError) throw saveError
  return summary
}
