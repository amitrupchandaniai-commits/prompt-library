import { describe, expect, it, vi } from "vitest"
import {
  describesMissingData,
  maxPromptCostUsd,
  PACK_TEST_MODELS,
  packTestCase,
  parseExampleInput,
  parsePositions,
  pickBest,
  resultLines,
  runPackTests,
  summarizeRuns,
  untestableReason,
  type PackTestPrompt,
} from "@/lib/pack-tests"
import type { CaseOutcome } from "@/lib/prompt-tests/run"
import { TestCaseSchema } from "@/lib/validations/prompt-tests"

// Made-up prompts only: real pack text must never be in this repository.
const prompt = (id: string, over: Partial<PackTestPrompt> = {}): PackTestPrompt => ({
  id,
  title: `Prompt ${id}`,
  purpose: "Writes a label.",
  prompt_text: "Write a label for {{ITEM}} at {{price}}.",
  example_input: "ITEM = a jar; PRICE = $3.",
  ...over,
})
const outcome = (score: number | null, costUsd = 0.01, output: string | null = "answer"): CaseOutcome => ({
  output,
  score,
  reason: null,
  error: score === null ? "no score" : null,
  costUsd,
  latencyMs: 1,
})

describe("parseExampleInput", () => {
  it("splits pairs, keeps punctuation inside values and drops the closing full stop", () => {
    expect(parseExampleInput("ITEM = a jar, 1.5 l; PRICE = $2,400 setup; then $30; Note_2 = x=y.")).toEqual({
      ITEM: "a jar, 1.5 l",
      PRICE: "$2,400 setup; then $30",
      NOTE_2: "x=y",
    })
  })
  it("returns nothing for text without pairs", () => expect(parseExampleInput("just some words")).toEqual({}))
})

it("flags examples that describe their data", () => {
  expect(describesMissingData("LINES = 60 pasted bank lines")).toBe(true)
  expect(describesMissingData("ITEM = a jar")).toBe(false)
  expect(describesMissingData(null)).toBe(false)
})

it("only tests prompts whose variables all have a value, in any case", () => {
  expect(untestableReason(prompt("1"))).toBeNull()
  expect(untestableReason(prompt("1", { example_input: "ITEM = a jar" }))).toContain("PRICE")
  expect(untestableReason(prompt("1", { example_input: null }))).toContain("ITEM, PRICE")
})

it("builds a valid test case with or without a purpose", () => {
  expect(TestCaseSchema.safeParse(packTestCase(prompt("1"))).success).toBe(true)
  expect(packTestCase(prompt("1", { purpose: null })).expectedPoints).toHaveLength(3)
})

describe("pickBest", () => {
  const [haiku, sonnet] = PACK_TEST_MODELS
  it("takes the highest score, then the cheaper model", () => {
    expect(pickBest([{ model: haiku, outcome: outcome(7) }, { model: sonnet, outcome: outcome(9, 0.05) }])?.model).toBe(sonnet)
    expect(pickBest([{ model: sonnet, outcome: outcome(9, 0.05) }, { model: haiku, outcome: outcome(9) }])?.model).toBe(haiku)
  })
  it("ignores unscored and empty answers", () => {
    expect(pickBest([{ model: haiku, outcome: outcome(null) }, { model: sonnet, outcome: outcome(0, 0, " ") }])).toBeNull()
  })
})

it("writes one line per model with the score, the reason and the answer", () => {
  const [haiku, sonnet] = PACK_TEST_MODELS
  const text = resultLines(
    prompt("1"),
    [
      { model: haiku, outcome: { ...outcome(3, 0.01, "two\nlines"), reason: "Made up a deadline." } },
      { model: sonnet, outcome: outcome(null) },
    ],
    "2026-01-01T00:00:00.000Z"
  )
  expect(text.endsWith("\n")).toBe(true)
  const lines = text.trimEnd().split("\n").map((line) => JSON.parse(line))
  expect(lines).toHaveLength(2)
  expect(lines[0]).toMatchObject({ title: "Prompt 1", model: haiku, score: 3, reason: "Made up a deadline.", output: "two\nlines" })
  expect(lines[1]).toMatchObject({ model: sonnet, score: null, error: "no score" })
})

it("reads --only positions and refuses anything that isn't one", () => {
  expect(parsePositions("16,17,19,20,26,27,29,44")).toEqual([16, 17, 19, 20, 26, 27, 29, 44])
  expect(parsePositions(" 3, 1 ,3")).toEqual([3, 1])
  for (const bad of ["", "0", "1,,2", "1,two", "-4", "1.5", "1;2"]) expect(parsePositions(bad), bad).toBeNull()
})

it("adds a run number to each result line only when there is more than one run", () => {
  const [haiku] = PACK_TEST_MODELS
  const lines = resultLines(
    prompt("1"),
    [
      { model: haiku, outcome: outcome(8), run: 1 },
      { model: haiku, outcome: outcome(5), run: 2 },
    ],
    "2026-01-01T00:00:00.000Z"
  )
    .trimEnd()
    .split("\n")
    .map((line) => JSON.parse(line))
  expect(lines.map((line) => [line.run, line.score])).toEqual([[1, 8], [2, 5]])
  expect("run" in JSON.parse(resultLines(prompt("1"), [{ model: haiku, outcome: outcome(8) }], "t"))).toBe(false)
})

it("costs up to N times as much for N runs", () => {
  expect(maxPromptCostUsd(prompt("1"), 3)).toBeCloseTo(maxPromptCostUsd(prompt("1")) * 3)
})

describe("summarizeRuns", () => {
  const [haiku, sonnet] = PACK_TEST_MODELS
  const runsOf = (model: string, scores: (number | null)[], costUsd = 0.01) =>
    scores.map((score, i) => ({ model, outcome: outcome(score, costUsd, `${model} run ${i + 1}`), run: i + 1 }))

  it("gives each model its lowest score, and the test score the higher of the two", () => {
    const result = summarizeRuns([...runsOf(haiku, [8, 6, 7]), ...runsOf(sonnet, [9, 3, 9])], 3)
    expect(result).toMatchObject({ scores: { [haiku]: 6, [sonnet]: 3 }, score: 6, model: haiku, runs: 3 })
  })

  it("keeps the better model's best-scored answer as the example", () => {
    expect(summarizeRuns([...runsOf(haiku, [6, 8, 7]), ...runsOf(sonnet, [5, 5, 5])], 3)?.output).toBe(`${haiku} run 2`)
  })

  it("gives a tie to the cheaper model", () => {
    expect(summarizeRuns([...runsOf(sonnet, [7, 7], 0.05), ...runsOf(haiku, [7, 9], 0.01)], 2)?.model).toBe(haiku)
  })

  it("leaves a model without a score when none of its runs was scored, and ignores unscored runs", () => {
    const result = summarizeRuns([...runsOf(haiku, [null, null]), ...runsOf(sonnet, [null, 4])], 2)
    expect(result).toMatchObject({ scores: { [haiku]: null, [sonnet]: 4 }, score: 4, model: sonnet })
  })

  it("is null when nothing was scored", () => {
    expect(summarizeRuns([...runsOf(haiku, [null]), ...runsOf(sonnet, [null])], 1)).toBeNull()
  })
})

describe("runPackTests", () => {
  const prompts = Array.from({ length: 12 }, (_, i) => prompt(String(i)))

  it("runs each prompt N times on each model, reports every run and saves the lowest scores", async () => {
    const save = vi.fn(async () => {})
    const onResult = vi.fn()
    const calls: Record<string, number> = {}
    const summary = await runPackTests({
      prompts: prompts.slice(0, 2),
      budgetUsd: 100,
      runs: 3,
      // Haiku scores 8, 7, 6 and Sonnet 5, 4, 3 on each prompt.
      runModel: async (p, _c, model) => {
        const n = (calls[p.id + model] = (calls[p.id + model] ?? 0) + 1)
        return outcome((model === "claude-haiku-5-5" ? 9 : 6) - n)
      },
      save,
      onResult,
    })
    expect(summary).toMatchObject({ saved: 2, unscored: [], notRun: [] })
    expect(summary.spentUsd).toBeCloseTo(0.12)
    expect(save).toHaveBeenCalledWith("0", {
      model: "claude-haiku-5-5",
      output: "answer",
      score: 6,
      scores: { "claude-haiku-5-5": 6, "claude-sonnet-5-5": 3 },
      runs: 3,
    })
    const reported = onResult.mock.calls[0][1] as { model: string; run: number }[]
    expect(reported).toHaveLength(6)
    expect(reported.map((o) => o.run).sort()).toEqual([1, 1, 2, 2, 3, 3])
  })

  it("counts every run when keeping to the budget", async () => {
    const most = maxPromptCostUsd(prompts[0], 3)
    const budgetUsd = most * 2.5
    const summary = await runPackTests({
      prompts,
      budgetUsd,
      runs: 3,
      runModel: async () => outcome(8, most / 6),
      save: async () => {},
    })
    expect(summary.spentUsd).toBeLessThanOrEqual(budgetUsd)
    expect(summary.saved).toBe(2)
    expect(summary.notRun).toHaveLength(10)
  })

  it("saves the best answer for every prompt and adds up the cost", async () => {
    const save = vi.fn(async () => {})
    const summary = await runPackTests({
      prompts,
      budgetUsd: 100,
      runModel: async (_p, _c, model) => outcome(model === "claude-sonnet-5-5" ? 9 : 6),
      save,
    })
    expect(save).toHaveBeenCalledTimes(12)
    expect(save).toHaveBeenCalledWith("0", {
      model: "claude-sonnet-5-5",
      output: "answer",
      score: 9,
      scores: { "claude-haiku-5-5": 6, "claude-sonnet-5-5": 9 },
      runs: 1,
    })
    expect(summary).toMatchObject({ saved: 12, unscored: [], notRun: [] })
    expect(summary.spentUsd).toBeCloseTo(0.24)
  })

  it("never goes over the budget, even if every call costs the most it can", async () => {
    const most = maxPromptCostUsd(prompts[0])
    const budgetUsd = most * 5.5
    const summary = await runPackTests({
      prompts,
      budgetUsd,
      runModel: async () => outcome(8, most / 2),
      save: async () => {},
    })
    expect(summary.spentUsd).toBeLessThanOrEqual(budgetUsd)
    expect(summary.saved).toBe(5)
    expect(summary.notRun).toHaveLength(7)
  })

  it("waits for running prompts when the next one doesn't fit yet", async () => {
    const most = maxPromptCostUsd(prompts[0])
    const budgetUsd = most * 1.5
    const summary = await runPackTests({
      prompts: prompts.slice(0, 4),
      budgetUsd,
      runModel: async () => outcome(8, most / 20),
      save: async () => {},
    })
    expect(summary).toMatchObject({ saved: 4, notRun: [] })
    expect(summary.spentUsd).toBeLessThanOrEqual(budgetUsd)
  })

  it("saves nothing for a prompt no model could be scored on", async () => {
    const save = vi.fn(async () => {})
    const summary = await runPackTests({ prompts: [prompts[0]], budgetUsd: 1, runModel: async () => outcome(null), save })
    expect(save).not.toHaveBeenCalled()
    expect(summary.unscored).toEqual(["Prompt 0"])
  })

  it("stops buying answers once one can't be saved", async () => {
    const runModel = vi.fn(async () => outcome(8))
    const run = runPackTests({
      prompts,
      budgetUsd: 100,
      runModel,
      save: async () => {
        throw new Error("no such column")
      },
    })
    await expect(run).rejects.toThrow("no such column")
    expect(runModel.mock.calls.length).toBeLessThanOrEqual(8)
  })
})
