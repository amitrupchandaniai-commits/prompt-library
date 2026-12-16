import { MODEL_PRICING } from "@/lib/ai/pricing"
import { TEST_MODELS } from "@/lib/validations/prompt-tests"
import { averageScore, type TestRun } from "./compare"

/** Average scores this close count as equally good: the grader isn't more precise than that. */
const SAME_QUALITY = 0.5
/** Below this, the prompt needs work more than it needs another model. */
const LOW_SCORE = 6

export type ModelStats = {
  model: string
  label: string
  /** Average test score, 0 to 10. Null if it was only tried in Prompt Tester. */
  score: number | null
  cases: number
  /** Average cost of one answer, without grading. Null if none was logged for this prompt. */
  costPerRun: number | null
}
type ScoredModel = ModelStats & { score: number }

export type Recommendation = {
  /** Null until a test has been scored. */
  best: ModelStats | null
  reason: string
  models: ModelStats[]
  /** The version the scores are for. */
  version: number | null
}

/** By what answers really cost, or by list price if that isn't known for both. */
const cheaperFirst = (a: ModelStats, b: ModelStats) =>
  a.costPerRun !== null && b.costPerRun !== null
    ? a.costPerRun - b.costPerRun
    : MODEL_PRICING[a.model].output - MODEL_PRICING[b.model].output

/** Latest scored run per model, for the newest version tested on two or more models, or else the newest tested. */
function runsToCompare(runs: TestRun[]): TestRun[] {
  const scored = runs.filter((r) => averageScore(r) !== null)
  const versions = [...new Set(scored.map((r) => r.versionNumber))].sort((a, b) => b - a)
  const perVersion = versions
    .map((version) =>
      TEST_MODELS.flatMap(({ model }) => scored.find((r) => r.versionNumber === version && r.model === model) ?? [])
    )
    .filter((found) => found.length > 0)
  return perVersion.find((found) => found.length > 1) ?? perVersion[0] ?? []
}

/** Only the test cases every model was scored on, so no model is judged on harder cases than another. */
function onSharedCases(runs: TestRun[]): TestRun[] {
  const scoredIds = runs.map((run) => run.results.filter((r) => r.score !== null).map((r) => r.testCaseId))
  const shared = scoredIds[0].filter((id) => id !== null && scoredIds.every((ids) => ids.includes(id)))
  if (shared.length === 0) return runs
  return runs.map((run) => ({ ...run, results: run.results.filter((r) => shared.includes(r.testCaseId)) }))
}

/**
 * The best model for a prompt: the cheapest one that scores about as well as
 * the top scorer. `runs` must be newest first; `costs` are past answers to this
 * prompt. Null if it has never been run.
 */
export function recommendModel(runs: TestRun[], costs: { model: string; costUsd: number }[]): Recommendation | null {
  const compared = onSharedCasesIfSeveral(runsToCompare(runs))

  const models = TEST_MODELS.flatMap(({ model, label }): ModelStats[] => {
    const run = compared.find((r) => r.model === model)
    const spent = costs.filter((c) => c.model === model).map((c) => c.costUsd)
    if (!run && spent.length === 0) return []
    return [
      {
        model,
        label,
        score: run ? averageScore(run) : null,
        cases: run ? run.results.filter((r) => r.score !== null).length : 0,
        costPerRun: spent.length > 0 ? spent.reduce((a, b) => a + b, 0) / spent.length : null,
      },
    ]
  })
  if (models.length === 0) return null

  const scored = models.filter((m): m is ScoredModel => m.score !== null)
  if (scored.length === 0) {
    return { best: null, models, version: null, reason: "Add test cases and run them to see which model answers best." }
  }

  const top = [...scored].sort((a, b) => b.score - a.score || cheaperFirst(a, b))[0]
  const best = scored.filter((m) => top.score - m.score <= SAME_QUALITY).sort(cheaperFirst)[0]
  return { best, models, version: compared[0].versionNumber, reason: explain(best, top, scored) }
}

function onSharedCasesIfSeveral(runs: TestRun[]): TestRun[] {
  return runs.length > 1 ? onSharedCases(runs) : runs
}

function explain(best: ScoredModel, top: ScoredModel, scored: ScoredModel[]): string {
  if (best.score < LOW_SCORE) {
    return `Best so far, but ${best.score.toFixed(1)}/10 is low. Improve the prompt before choosing a model.`
  }
  if (scored.length === 1) return "The only model tested so far. Run the tests on another one to compare."
  if (best !== top) {
    const saving =
      best.costPerRun !== null && top.costPerRun
        ? `for ${Math.round((1 - best.costPerRun / top.costPerRun) * 100)}% less per run`
        : "at a lower price"
    return `Almost as good as ${top.label} (${top.score.toFixed(1)}/10), ${saving}.`
  }
  const next = scored.filter((m) => m !== best).sort((a, b) => b.score - a.score)[0]
  return next.score === best.score
    ? `Scores the same as ${next.label} and costs less.`
    : `The highest score. ${next.label} got ${next.score.toFixed(1)}/10.`
}
