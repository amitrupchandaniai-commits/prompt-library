import { describe, expect, it, vi } from "vitest"
import {
  describesMissingData,
  maxPromptCostUsd,
  PACK_TEST_MODELS,
  packTestCase,
  parseExampleInput,
  pickBest,
  resultLines,
  runPackTests,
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

describe("runPackTests", () => {
  const prompts = Array.from({ length: 12 }, (_, i) => prompt(String(i)))

  it("saves the best answer for every prompt and adds up the cost", async () => {
    const save = vi.fn(async () => {})
    const summary = await runPackTests({
      prompts,
      budgetUsd: 100,
      runModel: async (_p, _c, model) => outcome(model === "claude-sonnet-5-5" ? 9 : 6),
      save,
    })
    expect(save).toHaveBeenCalledTimes(12)
    expect(save).toHaveBeenCalledWith("0", { model: "claude-sonnet-5-5", output: "answer", score: 9 })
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
