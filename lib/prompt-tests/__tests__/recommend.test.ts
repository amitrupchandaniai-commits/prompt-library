import { describe, expect, it } from "vitest"
import type { TestRun } from "../compare"
import { recommendModel } from "../recommend"

const HAIKU = "claude-haiku-5-5"
const SONNET = "claude-sonnet-5-5"
const OPUS = "claude-opus-5-5"

/** Scores by test case id; null = couldn't be scored. */
const run = (model: string, versionNumber: number, scores: Record<string, number | null>): TestRun => ({
  id: `${model}-${versionNumber}-${JSON.stringify(scores)}`,
  versionNumber,
  model,
  graderModel: SONNET,
  createdAt: "2026-12-01T00:00:00Z",
  results: Object.entries(scores).map(([testCaseId, score]) => ({
    id: `${model}-${testCaseId}`,
    testCaseId,
    snapshot: { name: testCaseId, inputValues: {}, inputText: "", expectedPoints: [], bannedContent: [], formatRules: [] },
    score,
    reason: null,
    error: null,
    costUsd: 0.5,
  })),
})
const costs = [
  { model: HAIKU, costUsd: 0.001 },
  { model: HAIKU, costUsd: 0.003 },
  { model: SONNET, costUsd: 0.02 },
]

describe("recommendModel", () => {
  it("has nothing to say about a prompt that was never run", () => expect(recommendModel([], [])).toBeNull())

  it("shows costs but no winner when the prompt was only tried in Prompt Tester", () => {
    const result = recommendModel([], costs)
    expect(result?.best).toBeNull()
    expect(result?.reason).toMatch(/Add test cases/)
    expect(result?.models.map((m) => [m.model, m.score, m.costPerRun])).toEqual([
      [HAIKU, null, 0.002],
      [SONNET, null, 0.02],
    ])
  })

  it("picks the cheaper model when the scores are about the same, and says what it saves", () => {
    const result = recommendModel([run(SONNET, 1, { a: 9, b: 9 }), run(HAIKU, 1, { a: 9, b: 8 })], costs)
    expect(result?.best?.model).toBe(HAIKU)
    expect(result?.reason).toBe("Almost as good as Claude Sonnet 5.5 (9.0/10), for 90% less per run.")
  })

  it("picks the better model when the difference is real", () => {
    const result = recommendModel([run(SONNET, 1, { a: 9 }), run(HAIKU, 1, { a: 7 })], costs)
    expect(result?.best?.model).toBe(SONNET)
    expect(result?.reason).toBe("The highest score. Claude Haiku 5.5 got 7.0/10.")
  })

  it("falls back to list prices when a cost wasn't logged", () => {
    const result = recommendModel([run(OPUS, 1, { a: 9 }), run(SONNET, 1, { a: 9 })], [])
    expect(result?.best).toMatchObject({ model: SONNET, costPerRun: null })
    expect(result?.reason).toBe("Scores the same as Claude Opus 5.5 and costs less.")
  })

  it("compares models only on the cases they share", () => {
    const result = recommendModel([run(SONNET, 1, { a: 8, hard: 2 }), run(HAIKU, 1, { a: 6, hard: null })], costs)
    expect(result?.best).toMatchObject({ model: SONNET, score: 8, cases: 1 })
  })

  it("prefers the newest version tested on two models over a newer one tested on one", () => {
    const runs = [run(HAIKU, 3, { a: 10 }), run(SONNET, 2, { a: 9 }), run(HAIKU, 2, { a: 6 }), run(HAIKU, 1, { a: 9 })]
    expect(recommendModel(runs, costs)).toMatchObject({ version: 2, best: { model: SONNET } })
  })

  it("is honest about a single model and about low scores", () => {
    expect(recommendModel([run(HAIKU, 1, { a: 9 })], costs)?.reason).toMatch(/only model tested/)
    expect(recommendModel([run(HAIKU, 1, { a: 4 })], costs)?.reason).toMatch(/4\.0\/10 is low/)
  })

  it("ignores models that are no longer offered and runs without scores", () => {
    expect(recommendModel([run("claude-opus-5", 1, { a: 9 }), run(HAIKU, 1, { a: null })], [])).toBeNull()
  })
})
