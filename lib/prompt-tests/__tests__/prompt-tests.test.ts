import { describe, expect, it, vi } from "vitest"
import { AIOutputError, type AIProvider, type GenerateTextResult } from "@/lib/ai/types"
import { estimateCostUsd, MODEL_PRICING } from "@/lib/ai/pricing"
import { GRADER_MODEL, splitLines, TEST_MODELS, TestCaseSchema, type TestCaseInput } from "@/lib/validations/prompt-tests"
import { GRADER_MAX_TOKENS, maxRunCostUsd, TEST_MAX_TOKENS } from "../cost"
import { droppedScores, needsRerun, scoreChanges, scoreMatrix, type TestRun } from "../compare"
import { buildGraderPrompt, buildTestPrompt, missingVariables } from "../prompts"
import { upperBoundTokens } from "@/lib/costs/estimate"
import { forEachLimited, runTestCase } from "../run"

const testCase: TestCaseInput = {
  name: "Refund",
  inputValues: { NAME: "Sara" },
  inputText: "",
  expectedPoints: ["Apologises"],
  bannedContent: ["Blames the customer"],
  formatRules: ["Under 100 words"],
}

describe("TestCaseSchema", () => {
  it("needs at least one thing to check", () => {
    expect(TestCaseSchema.safeParse({ name: "x" }).success).toBe(false)
    expect(TestCaseSchema.safeParse({ name: "x", formatRules: ["One line"] }).success).toBe(true)
  })

  it("splits criteria one per line", () => {
    expect(splitLines(" a \n\n b\r\n")).toEqual(["a", "b"])
  })
})

describe("test prompt", () => {
  it("fills variables and appends free-text input", () => {
    expect(buildTestPrompt("Hi {{NAME}}", testCase)).toBe("Hi Sara")
    expect(buildTestPrompt("Hi {{name}}", testCase)).toBe("Hi Sara")
    expect(buildTestPrompt("Summarise", { inputValues: {}, inputText: "Text" })).toBe("Summarise\n\nInput:\nText")
  })

  it("finds variables without a value", () => {
    expect(missingVariables("{{NAME}} {{ORDER}}", testCase)).toEqual(["ORDER"])
    expect(missingVariables("{{name}} {{order}}", testCase)).toEqual(["ORDER"])
  })

  it("gives the grader the prompt, the answer and all three lists", () => {
    const text = buildGraderPrompt("Hi Sara", "Sorry!", testCase)
    for (const part of ["Hi Sara", "Sorry!", "Apologises", "Blames the customer", "Under 100 words"]) {
      expect(text).toContain(part)
    }
  })
})

describe("cost", () => {
  it("has a price for the grader and every model on offer", () => {
    for (const model of [GRADER_MODEL, ...TEST_MODELS.map((m) => m.model)]) {
      expect(MODEL_PRICING[model]).toBeDefined()
    }
  })

  it("charges Haiku 5.5 its higher rate only above 100K prompt tokens", () => {
    expect(estimateCostUsd("claude-haiku-5-5", 100_000, 1000)).toBeCloseTo(0.0105, 6)
    expect(estimateCostUsd("claude-haiku-5-5", 200_000, 1000)).toBeCloseTo(0.1025, 6)
  })

  it("counts non-Latin text as more tokens", () => {
    expect(upperBoundTokens("مرحبا")).toBeGreaterThan(upperBoundTokens("hello"))
  })

  it("is never below full output on both calls, and scales with cases", () => {
    const one = maxRunCostUsd("claude-opus-5-5", "Hi {{NAME}}", [testCase])
    expect(one).toBeGreaterThan(
      estimateCostUsd("claude-opus-5-5", 0, TEST_MAX_TOKENS) +
        estimateCostUsd(GRADER_MODEL, TEST_MAX_TOKENS, GRADER_MAX_TOKENS)
    )
    expect(maxRunCostUsd("claude-opus-5-5", "Hi {{NAME}}", [testCase, testCase])).toBeCloseTo(one * 2, 8)
    expect(maxRunCostUsd("claude-opus-5-5", "Hi", [])).toBe(0)
    // A higher answer limit is paid for twice: written by the model, read by the grader.
    expect(maxRunCostUsd("claude-opus-5-5", "Hi {{NAME}}", [testCase], TEST_MAX_TOKENS + 1000) - one).toBeCloseTo(
      estimateCostUsd("claude-opus-5-5", 0, 1000) + estimateCostUsd(GRADER_MODEL, 1000, 0),
      8
    )
  })
})

describe("runTestCase", () => {
  const answer: GenerateTextResult = {
    text: "Sorry, Sara", stopReason: "complete", provider: "anthropic", model: "claude-haiku-5-5",
    inputTokens: 10, outputTokens: 20, latencyMs: 5,
  }
  const grade = { data: { score: 9, reason: "Good" }, provider: "anthropic", model: GRADER_MODEL, inputTokens: 30, outputTokens: 5, latencyMs: 3 }

  function setup(over: { generateText?: () => Promise<GenerateTextResult>; generateStructured?: () => Promise<unknown> } = {}) {
    const provider = { name: "anthropic", model: "claude-haiku-5-5", generateText: vi.fn(over.generateText ?? (async () => answer)) } as unknown as AIProvider
    const grader = { name: "anthropic", model: GRADER_MODEL, generateStructured: vi.fn(over.generateStructured ?? (async () => grade)) } as unknown as AIProvider
    const log = vi.fn(async () => 0.01)
    return { grader, log, run: () => runTestCase({ userId: "u", promptText: "Hi {{NAME}}", testCase, provider, grader, log }) }
  }

  it("scores the answer and logs both calls", async () => {
    const { run, log } = setup()
    expect(await run()).toMatchObject({ score: 9, reason: "Good", output: "Sorry, Sara", error: null, costUsd: 0.02 })
    expect(log).toHaveBeenNthCalledWith(1, expect.objectContaining({ feature: "prompt_test", outputTokens: 20 }))
    expect(log).toHaveBeenNthCalledWith(2, expect.objectContaining({ feature: "prompt_test_grader", model: GRADER_MODEL, inputTokens: 30 }))
  })

  it.each(["max_tokens", "refusal"] as const)("doesn't score or grade a %s answer, but logs its cost", async (stopReason) => {
    const { run, log, grader } = setup({ generateText: async () => ({ ...answer, stopReason }) })
    const outcome = await run()
    expect(outcome.score).toBeNull()
    expect(outcome.error).toBeTruthy()
    expect(grader.generateStructured).not.toHaveBeenCalled()
    expect(log).toHaveBeenCalledTimes(1)
  })

  it("gives an empty answer 0 without paying for grading", async () => {
    const { run, grader } = setup({ generateText: async () => ({ ...answer, text: " " }) })
    expect((await run()).score).toBe(0)
    expect(grader.generateStructured).not.toHaveBeenCalled()
  })

  it("leaves the score empty when the grader fails, and logs the tokens it used", async () => {
    const { run, log } = setup({
      generateStructured: async () => {
        throw new AIOutputError("bad json", { inputTokens: 300, outputTokens: 50, latencyMs: 9 })
      },
    })
    expect(await run()).toMatchObject({ score: null, output: "Sorry, Sara", costUsd: 0.02 })
    expect(log).toHaveBeenLastCalledWith(expect.objectContaining({ feature: "prompt_test_grader", inputTokens: 300, outputTokens: 50, error: "bad json" }))
  })

  it("reports a failed model call without throwing", async () => {
    const { run } = setup({ generateText: async () => { throw new Error("network") } })
    expect(await run()).toMatchObject({ score: null, output: null })
  })
})

describe("forEachLimited", () => {
  it("runs everything without exceeding the limit", async () => {
    let active = 0
    let peak = 0
    const done: number[] = []
    await forEachLimited([1, 2, 3, 4, 5, 6, 7], 3, async (n) => {
      peak = Math.max(peak, ++active)
      await new Promise((r) => setTimeout(r, 1))
      active--
      done.push(n)
    })
    expect(done.sort()).toEqual([1, 2, 3, 4, 5, 6, 7])
    expect(peak).toBe(3)
  })
})

describe("score comparison", () => {
  let n = 0
  const run = (version: number, score: number | null, over: { model?: string; snapshot?: Partial<TestCaseInput>; testCaseId?: string | null } = {}): TestRun => ({
    id: `run-${++n}`, versionNumber: version, model: over.model ?? "haiku", graderModel: "g", createdAt: "2026-01-01T00:00:00Z",
    results: [{
      id: `r-${n}`, testCaseId: over.testCaseId === undefined ? "c1" : over.testCaseId,
      snapshot: { ...testCase, ...over.snapshot }, score, reason: null, error: null, costUsd: 0,
    }],
  })

  it("flags a drop after an edit", () => {
    const [v2, v1] = [run(2, 6), run(1, 9)]
    expect(droppedScores([v2, v1], v2)).toEqual([{ resultId: v2.results[0].id, caseName: "Refund", before: 9, after: 6, beforeVersion: 1 }])
  })

  it("keeps flagging the drop when the worse version is run again", () => {
    const runs = [run(2, 6), run(2, 6), run(1, 9)]
    expect(droppedScores(runs, runs[0])).toHaveLength(1)
  })

  it("falls back to an earlier run of the same version", () => {
    const runs = [run(1, 5), run(1, 7)]
    expect(droppedScores(runs, runs[0])).toHaveLength(1)
  })

  it("doesn't flag improvements, other models, edited cases or unscored results", () => {
    const pairs: [TestRun, TestRun][] = [
      [run(2, 9), run(1, 6)],
      [run(2, 6), run(1, 9, { model: "opus" })],
      [run(2, 6), run(1, 9, { snapshot: { expectedPoints: ["Something else"] } })],
      [run(2, null), run(1, 9)],
      [run(2, 6, { testCaseId: null }), run(1, 9, { testCaseId: null })],
    ]
    for (const pair of pairs) expect(droppedScores(pair, pair[0])).toEqual([])
  })

  it("still compares when only the case name or stored key order changed", () => {
    const now = run(2, 6, { snapshot: { name: "Renamed", inputValues: { A: "1", B: "2" } } })
    const before = run(1, 9, { snapshot: { inputValues: { B: "2", A: "1" } } })
    expect(scoreChanges([now, before], now)).toHaveLength(1)
  })

  it("skips a failed run when looking for the last score", () => {
    const runs = [run(3, 6), run(2, null), run(1, 9)]
    expect(droppedScores(runs, runs[0])[0].beforeVersion).toBe(1)
  })

  it("builds a version by model table from the latest scored runs", () => {
    const { models, rows } = scoreMatrix([run(2, null), run(2, 8), run(2, 3), run(1, 5, { model: "opus" })])
    expect(models).toEqual(["haiku", "opus"])
    expect(rows).toEqual([
      { version: 2, cells: [{ average: 8, scored: 1 }, null] },
      { version: 1, cells: [null, { average: 5, scored: 1 }] },
    ])
  })

  it("offers a rerun only when tests ran before but not on this version", () => {
    expect(needsRerun([run(1, 9)], 1, 2)).toBe(true)
    expect(needsRerun([run(2, 9), run(1, 9)], 1, 2)).toBe(false)
    expect(needsRerun([], 1, 2)).toBe(false)
    expect(needsRerun([run(1, 9)], 0, 2)).toBe(false)
  })
})
