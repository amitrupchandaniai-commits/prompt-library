import { describe, expect, it, vi } from "vitest"
import type { AIProvider, GenerateTextResult } from "@/lib/ai/types"
import { estimateCostUsd } from "@/lib/ai/pricing"
import { GRADER_MAX_TOKENS, TEST_MAX_TOKENS } from "@/lib/prompt-tests/cost"
import { ChainSchema } from "@/lib/validations/chains"
import { GRADER_MODEL } from "@/lib/validations/prompt-tests"
import {
  buildStepPrompt,
  chainProblem,
  chainSnapshot,
  chainVariables,
  currentChainVersion,
  missingChainValues,
  type ChainStep,
} from "../chain"
import { maxChainCostUsd, maxChainTestCostUsd } from "../cost"
import { runChain, runChainTestCase } from "../run"

const step = (title: string, promptText: string, inputVariable: string | null = null): ChainStep => ({
  promptId: `p-${title}`,
  promptVersionId: `v-${title}`,
  versionNumber: 1,
  title,
  promptText,
  inputVariable,
})

const STEPS = [
  step("Summarise", "Summarise {{NOTES}} for {{CLIENT}}"),
  step("Draft", "Write to {{Client}} about: {{notes}}", "NOTES"),
  step("Shorten", "Make it shorter"),
]
const INPUT = { inputValues: { NOTES: "raw notes", CLIENT: "Acme" }, inputText: "" }

describe("linking steps", () => {
  it("asks for each variable once, leaving out only the ones a previous answer fills", () => {
    expect(chainVariables(STEPS)).toEqual(["NOTES", "CLIENT"])
    expect(chainVariables(STEPS.slice(1))).toEqual(["CLIENT"])
    expect(missingChainValues(STEPS, { inputValues: { NOTES: " ", CLIENT: "Acme" } })).toEqual(["NOTES"])
  })

  it("puts the previous answer in the variable, or after the prompt", () => {
    expect(buildStepPrompt(STEPS[0], 0, { ...INPUT, inputText: "Extra" }, "")).toBe(
      "Summarise raw notes for Acme\n\nInput:\nExtra"
    )
    expect(buildStepPrompt(STEPS[1], 1, { ...INPUT, inputText: "Extra" }, "the summary")).toBe(
      "Write to Acme about: the summary"
    )
    expect(buildStepPrompt(STEPS[2], 2, INPUT, "the draft")).toBe("Make it shorter\n\nInput:\nthe draft")
  })

  it("doesn't fill in variables that turn up inside an answer", () => {
    expect(buildStepPrompt(STEPS[1], 1, INPUT, "Dear {{CLIENT}} $&")).toBe("Write to Acme about: Dear {{CLIENT}} $&")
  })

  it("says what stops a chain from running", () => {
    expect(chainProblem(STEPS)).toBeNull()
    expect(chainProblem(STEPS.slice(0, 1))).toMatch(/at least 2/)
    expect(chainProblem([STEPS[0], { ...STEPS[1], promptId: null }])).toMatch(/step 2 was deleted/)
    expect(chainProblem([STEPS[0], { ...STEPS[1], promptText: "No variable now" }])).toMatch(/no longer has {{NOTES}}/)
  })

  it("ignores a link on the first step and limits the number of steps", () => {
    const item = { promptId: "00000000-0000-4000-8000-000000000001", inputVariable: "TEXT" }
    expect(ChainSchema.parse({ name: "A", steps: [item, item] }).steps.map((s) => s.inputVariable)).toEqual([null, "TEXT"])
    expect(ChainSchema.safeParse({ name: "A", steps: [item] }).success).toBe(false)
    expect(ChainSchema.safeParse({ name: "A", steps: Array(6).fill(item) }).success).toBe(false)
  })
})

describe("currentChainVersion", () => {
  const latest = { versionNumber: 3, steps: chainSnapshot(STEPS) }

  it("changes when a link or any prompt's version does, but not when a prompt is renamed", () => {
    expect(currentChainVersion(STEPS, undefined)).toBe(1)
    expect(currentChainVersion(STEPS, latest)).toBe(3)
    expect(currentChainVersion([{ ...STEPS[0], title: "New name" }, ...STEPS.slice(1)], latest)).toBe(3)
    expect(currentChainVersion([{ ...STEPS[0], promptVersionId: "v2", versionNumber: 2 }, ...STEPS.slice(1)], latest)).toBe(4)
    expect(currentChainVersion([STEPS[0], { ...STEPS[1], inputVariable: null }, STEPS[2]], latest)).toBe(4)
  })
})

const testCase = { ...INPUT, name: "Case", expectedPoints: ["Short"], bannedContent: [], formatRules: [] }

describe("cost", () => {
  it("is never below full output on every call, including the answers passed along", () => {
    const model = "claude-sonnet-5-5"
    const steps = 3 * estimateCostUsd(model, 0, TEST_MAX_TOKENS) + 2 * estimateCostUsd(model, TEST_MAX_TOKENS, 0)
    expect(maxChainCostUsd(model, STEPS, INPUT)).toBeGreaterThan(steps)
    // The grader reads the last prompt (with the answer before it) and the final answer.
    const grading = estimateCostUsd(GRADER_MODEL, 2 * TEST_MAX_TOKENS, GRADER_MAX_TOKENS)
    const one = maxChainTestCostUsd(model, STEPS, [testCase])
    expect(one).toBeGreaterThan(steps + grading)
    expect(maxChainTestCostUsd(model, STEPS, [testCase, testCase])).toBeCloseTo(2 * one)
  })

  it("counts an answer once for every place it goes", () => {
    const twice = [STEPS[0], step("Twice", "{{X}} and {{x}}", "X")]
    const once = [STEPS[0], step("Once", "{{X}} and more", "X")]
    const extra = maxChainCostUsd("claude-opus-5-5", twice, INPUT) - maxChainCostUsd("claude-opus-5-5", once, INPUT)
    expect(extra).toBeCloseTo(estimateCostUsd("claude-opus-5-5", TEST_MAX_TOKENS, 0), 3)
  })
})

describe("running", () => {
  const usage = { provider: "anthropic" as const, model: "claude-haiku-5-5", inputTokens: 10, outputTokens: 5, latencyMs: 100 }

  function setup(answers: (Partial<GenerateTextResult> | Error)[]) {
    const generateText = vi.fn(async () => {
      const next = answers.shift()
      if (next instanceof Error) throw next
      return { text: "", stopReason: "complete" as const, ...usage, ...next }
    })
    const generateStructured = vi.fn(async (params: { prompt: string }) => ({
      data: { score: params.prompt ? 8 : 0, reason: "Good" },
      ...usage,
      model: GRADER_MODEL,
    }))
    return {
      generateText,
      generateStructured,
      provider: { name: "anthropic", model: "claude-haiku-5-5", generateText } as unknown as AIProvider,
      grader: { name: "anthropic", model: GRADER_MODEL, generateStructured } as unknown as AIProvider,
      log: vi.fn(async () => 0.01),
    }
  }
  const base = { userId: "u", steps: STEPS }

  it("feeds each answer to the next step and grades only the last one", async () => {
    const { provider, grader, log, generateText, generateStructured } = setup([{ text: "one" }, { text: "two" }, { text: "three" }])
    const outcome = await runChainTestCase({ ...base, testCase, provider, grader, log })

    expect(generateText.mock.calls.map(([p]: unknown[]) => (p as { prompt: string }).prompt)).toEqual([
      "Summarise raw notes for Acme",
      "Write to Acme about: one",
      "Make it shorter\n\nInput:\ntwo",
    ])
    expect(outcome).toMatchObject({ score: 8, reason: "Good", error: null, latencyMs: 300 })
    expect(outcome.costUsd).toBeCloseTo(0.04)
    expect(outcome.outputs.map((o) => o.output)).toEqual(["one", "two", "three"])
    const graded = generateStructured.mock.calls[0][0].prompt
    expect(graded).toContain("<answer_to_grade>\nthree\n</answer_to_grade>")
    expect(graded).toContain("NOTES: raw notes")
    expect(log.mock.calls.map(([e]: unknown[]) => (e as { feature: string; promptId?: string }).promptId)).toEqual([
      "p-Summarise",
      "p-Draft",
      "p-Shorten",
      undefined,
    ])
  })

  it("stops at the first step that fails and doesn't pay for grading", async () => {
    for (const [bad, message] of [
      [new Error("down"), /Step 2: the model couldn't be reached/],
      [{ text: "cut", stopReason: "max_tokens" }, /Step 2: the answer hit the length limit/],
      [{ text: "no", stopReason: "refusal" }, /Step 2: the model declined/],
    ] as const) {
      const { provider, grader, log, generateText, generateStructured } = setup([{ text: "one" }, bad])
      const outcome = await runChainTestCase({ ...base, testCase, provider, grader, log })
      expect(outcome.score).toBeNull()
      expect(outcome.error).toMatch(message)
      expect(outcome.outputs[0]).toEqual({ title: "Summarise", output: "one" })
      expect(generateText).toHaveBeenCalledTimes(2)
      expect(log).toHaveBeenCalledTimes(2)
      expect(generateStructured).not.toHaveBeenCalled()
    }
  })

  it("scores 0 when a step answers with nothing", async () => {
    const { provider, grader, log } = setup([{ text: "one" }, { text: " " }])
    expect(await runChainTestCase({ ...base, testCase, provider, grader, log })).toMatchObject({
      score: 0,
      reason: "Step 2 returned an empty answer.",
      error: null,
    })
  })

  it("keeps a last answer that was cut off, with a note", async () => {
    const { provider, log } = setup([{ text: "one" }, { text: "two" }, { text: "thr", stopReason: "max_tokens" }])
    const outcome = await runChain({ ...base, input: INPUT, provider, feature: "prompt_chain", log })
    expect(outcome.outputs).toHaveLength(3)
    expect(outcome.error).toMatch(/Step 3: the answer hit the length limit/)
  })
})
