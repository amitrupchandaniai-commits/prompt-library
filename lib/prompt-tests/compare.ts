import type { TestCaseInput } from "@/lib/validations/prompt-tests"

export type TestResult = {
  id: string
  testCaseId: string | null
  snapshot: TestCaseInput
  score: number | null
  reason: string | null
  error: string | null
  costUsd: number
}

export type TestRun = {
  id: string
  versionNumber: number
  model: string
  graderModel: string
  createdAt: string
  results: TestResult[]
}

export type ScoreChange = {
  resultId: string
  caseName: string
  before: number
  after: number
  beforeVersion: number
}

export function averageScore(run: Pick<TestRun, "results">): number | null {
  const scores = run.results.map((r) => r.score).filter((s): s is number => s !== null)
  return scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : null
}

/** Ignores the name and key order (Postgres jsonb reorders keys), so only a real change of test counts. */
function fingerprint(c: TestCaseInput): string {
  const values = Object.entries(c.inputValues).sort(([a], [b]) => (a < b ? -1 : 1))
  return JSON.stringify([values, c.inputText, c.expectedPoints, c.bannedContent, c.formatRules])
}

/**
 * Score changes for `run`, per test case, against the last score on the same
 * model. An earlier *version* is preferred over an earlier run of the same
 * version, so rerunning a worse version doesn't make the drop disappear.
 * Cases that were edited since aren't compared: the score would mean
 * something different.
 *
 * `runs` must be sorted newest first.
 */
export function scoreChanges(runs: TestRun[], run: TestRun): ScoreChange[] {
  const earlier = runs
    .slice(runs.findIndex((r) => r.id === run.id) + 1)
    .filter((r) => r.model === run.model && r.graderModel === run.graderModel)

  return run.results.flatMap((result) => {
    if (result.score === null || !result.testCaseId) return []
    const current = fingerprint(result.snapshot)
    const candidates = earlier.flatMap((r) =>
      r.results
        .filter((x) => x.testCaseId === result.testCaseId && x.score !== null && fingerprint(x.snapshot) === current)
        .map((x) => ({ score: x.score as number, version: r.versionNumber }))
    )
    const baseline = candidates.find((c) => c.version !== run.versionNumber) ?? candidates[0]
    if (!baseline) return []
    return [
      {
        resultId: result.id,
        caseName: result.snapshot.name,
        before: baseline.score,
        after: result.score,
        beforeVersion: baseline.version,
      },
    ]
  })
}

export function droppedScores(runs: TestRun[], run: TestRun): ScoreChange[] {
  return scoreChanges(runs, run).filter((c) => c.after < c.before)
}

/** Latest average per version and model, for the version × model table. Newest version first. */
export function scoreMatrix(runs: TestRun[]) {
  const models = [...new Set(runs.map((r) => r.model))]
  const versions = [...new Set(runs.map((r) => r.versionNumber))].sort((a, b) => b - a)
  return {
    models,
    rows: versions.map((version) => ({
      version,
      cells: models.map((model) => {
        const run = runs.find(
          (r) => r.versionNumber === version && r.model === model && averageScore(r) !== null
        )
        return run
          ? { average: averageScore(run) as number, scored: run.results.filter((r) => r.score !== null).length }
          : null
      }),
    })),
  }
}

/** True when tests have been run before but not on the current version. */
export function needsRerun(runs: TestRun[], caseCount: number, currentVersion: number | undefined): boolean {
  return (
    caseCount > 0 &&
    currentVersion !== undefined &&
    runs.length > 0 &&
    !runs.some((r) => r.versionNumber === currentVersion)
  )
}
