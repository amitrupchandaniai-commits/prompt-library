import { describe, expect, it, vi } from "vitest"
import { AIOutputError, type AIProvider } from "@/lib/ai/types"
import {
  asTestPrompt,
  buildRewritePrompt,
  FACTS_RULE,
  formatExampleInput,
  maxGalleryPromptCostUsd,
  REWRITE_SYSTEM,
  rewriteGallery,
  rewriteOne,
  rewriteProblems,
  type GalleryRow,
  type Rewrite,
} from "@/lib/gallery-rewrite"
import { packTestCase, parseExampleInput } from "@/lib/pack-tests"
import type { CaseOutcome } from "@/lib/prompt-tests/run"

const row = (id: string): GalleryRow & { category: string } => ({
  id,
  title: `Labels - Analyze #${id}`,
  prompt_text: "Act as a senior specialist. Make labels for [BUSINESS/PROJECT].",
  use_case: "labels",
  tags: ["labels", "analyze"],
  category: "Made up",
})

const good = (over: Partial<Rewrite> = {}): Rewrite => ({
  title: "Jar label from a recipe",
  description: "Writes a jar label for a home cook.",
  promptText: [
    "Context: I make {{PRODUCT}} at home and sell it at {{MARKET}}.",
    "Objective: Write the label for one jar.",
    `Style: Short and plain. ${FACTS_RULE}`,
    "Tone: Friendly.",
    "Audience: Shoppers at the market.",
    "Response: A name of up to 4 words, then one line of 12 words. Nothing else.",
  ].join("\n"),
  exampleValues: [
    { name: "PRODUCT", value: "plum jam; no added sugar" },
    { name: "MARKET", value: "the Saturday market." },
  ],
  ...over,
})
const swap = (from: string, to: string) => good({ promptText: good().promptText.replace(from, to) })
const outcome = (score: number | null, costUsd = 0.01): CaseOutcome => ({
  output: score === null ? null : "answer",
  score,
  reason: null,
  error: score === null ? "no score" : null,
  costUsd,
  latencyMs: 1,
})

describe("rewriteProblems", () => {
  it("passes a rewrite in the right shape", () => {
    expect(rewriteProblems(good())).toEqual([])
  })

  it.each([
    ["an old-style title", good({ title: "Labels - Analyze #1" }), /Topic - Type/],
    ["a missing part", swap("Tone: Friendly.\n", ""), /missing part: Tone/],
    ["parts out of order", swap("Tone: Friendly.\nAudience: Shoppers at the market.", "Audience: Shoppers.\nTone: Friendly."), /order/],
    ["no facts rule", swap(FACTS_RULE, "Use only my facts."), /facts rule/],
    ["a different ending", swap("Nothing else.", "Thanks."), /must end with/],
    [
      "no variable in Context",
      good({ promptText: good().promptText.replace("{{PRODUCT}}", "jam").replace("{{MARKET}}", "a market") }),
      /Context has no/,
    ],
    ["a lower-case variable", swap("{{MARKET}}", "{{market}}"), /UPPER_CASE: market/],
    ["an old square-bracket placeholder", swap("one jar", "[BUSINESS/PROJECT]"), /square-bracket/],
    ["a variable with no example", good({ exampleValues: [{ name: "PRODUCT", value: "jam" }] }), /no value for MARKET/],
    [
      "an example value that reads back as two variables",
      good({ exampleValues: [{ name: "PRODUCT", value: "jam; SIZE = big" }, { name: "MARKET", value: "x" }] }),
      /can't be read back/,
    ],
  ])("rejects %s", (_name, rewrite, message) => {
    expect(rewriteProblems(rewrite).join("\n")).toMatch(message)
  })

  it("allows [ADD: ...] in the prompt", () => {
    expect(rewriteProblems(swap("Short and plain.", "Short. Mark gaps as [ADD: price]."))).toEqual([])
  })
})

describe("the example input", () => {
  it("reads back to the values the model gave", () => {
    expect(parseExampleInput(formatExampleInput(good().exampleValues))).toEqual({
      PRODUCT: "plum jam; no added sugar",
      MARKET: "the Saturday market",
    })
  })

  it("is graded like a pack prompt, with the description as its purpose", () => {
    const prompt = asTestPrompt("1", good())
    expect(packTestCase(prompt).expectedPoints[0]).toContain("Writes a jar label")
    expect(packTestCase(prompt).inputValues.PRODUCT).toBe("plum jam; no added sugar")
  })
})

describe("the request to the model", () => {
  it("names the category, topic and angle, and carries the exact rule", () => {
    expect(buildRewritePrompt(row("1"), "Made up")).toContain("Category: Made up\nTopic: labels\nAngle: analyze")
    expect(REWRITE_SYSTEM).toContain(FACTS_RULE)
  })
})

describe("rewriteOne", () => {
  const provider = (generateStructured: AIProvider["generateStructured"]) =>
    ({ name: "anthropic", model: "claude-sonnet-5-5", generateStructured }) as AIProvider

  it("logs the call under no user and returns its cost", async () => {
    const log = vi.fn(async () => 0.02)
    const generate = vi.fn(async () => ({
      data: good(),
      provider: "anthropic",
      model: "claude-sonnet-5-5",
      inputTokens: 10,
      outputTokens: 20,
      latencyMs: 5,
    }))
    const attempt = await rewriteOne({ row: row("1"), category: "Made up", provider: provider(generate as never), log })
    expect(attempt).toEqual({ rewrite: good(), error: null, costUsd: 0.02 })
    expect(log).toHaveBeenCalledWith(expect.objectContaining({ userId: null, feature: "gallery_rewrite", outputTokens: 20 }))
  })

  it("still logs what a failed call cost", async () => {
    const log = vi.fn(async () => 0.01)
    const generate = async () => {
      throw new AIOutputError("bad shape", { inputTokens: 10, outputTokens: 20, latencyMs: 5 })
    }
    const attempt = await rewriteOne({ row: row("1"), category: "Made up", provider: provider(generate as never), log })
    expect(attempt).toEqual({ rewrite: null, error: "bad shape", costUsd: 0.01 })
    expect(log).toHaveBeenCalledWith(expect.objectContaining({ error: "bad shape", outputTokens: 20 }))
  })
})

describe("rewriteGallery", () => {
  const run = (over: Partial<Parameters<typeof rewriteGallery>[0]> = {}) => {
    const save = vi.fn(async () => {})
    const test = vi.fn(async () => outcome(8))
    const rewrite = vi.fn(async () => ({ rewrite: good(), error: null, costUsd: 0.02 }))
    const opts = { rows: [row("1"), row("2")], budgetUsd: 20, alreadySpentUsd: 0, rewrite, test, save, ...over }
    return { save, test: opts.test, rewrite: opts.rewrite, done: rewriteGallery(opts) }
  }

  it("saves the new prompt, example and score", async () => {
    const { save, done } = run()
    const summary = await done
    expect(summary.results.map((r) => r.status)).toEqual(["saved", "saved"])
    expect(summary.spentUsd).toBeCloseTo(0.06)
    expect(save).toHaveBeenCalledWith(row("1"), expect.objectContaining({ title: "Jar label from a recipe" }), "answer", 8)
  })

  it("leaves a row alone when the rewrite is the wrong shape, without paying to test it", async () => {
    const { save, test, done } = run({
      rewrite: async () => ({ rewrite: good({ title: "Labels - Analyze #1" }), error: null, costUsd: 0.02 }),
    })
    const summary = await done
    expect(summary.results.map((r) => r.status)).toEqual(["invalid", "invalid"])
    expect(test).not.toHaveBeenCalled()
    expect(save).not.toHaveBeenCalled()
  })

  it("leaves a row alone when the model fails or the answer has no score", async () => {
    const failed = run({ rewrite: async () => ({ rewrite: null, error: "down", costUsd: 0 }) })
    expect((await failed.done).results[0]).toMatchObject({ status: "rewrite_failed", problems: ["down"] })
    const unscored = run({ test: async () => outcome(null) })
    expect((await unscored.done).results[0].status).toBe("unscored")
    expect(failed.save).not.toHaveBeenCalled()
    expect(unscored.save).not.toHaveBeenCalled()
  })

  it("counts earlier runs and stops before the budget, not after", async () => {
    const most = maxGalleryPromptCostUsd(row("1"), "Made up")
    const fitsOne = run({ budgetUsd: 10 + most * 1.5, alreadySpentUsd: 10, test: async () => outcome(8, most) })
    const summary = await fitsOne.done
    expect(summary.results).toHaveLength(1)
    expect(summary.notRun).toEqual(["Labels - Analyze #2"])

    const fitsNone = run({ budgetUsd: 20, alreadySpentUsd: 20 - most / 2 })
    expect((await fitsNone.done).results).toHaveLength(0)
    expect(fitsNone.rewrite).not.toHaveBeenCalled()
  })

  it("stops buying when a save fails", async () => {
    const rewrite = vi.fn(async () => ({ rewrite: good(), error: null, costUsd: 0.02 }))
    const { done } = run({
      rows: [row("1"), row("2"), row("3"), row("4"), row("5")],
      rewrite,
      save: async () => {
        throw new Error("database down")
      },
    })
    await expect(done).rejects.toThrow("database down")
    expect(rewrite.mock.calls.length).toBeLessThan(5)
  })

  it("can't cost more per prompt than a few cents at the very worst", () => {
    expect(maxGalleryPromptCostUsd(row("1"), "Made up")).toBeLessThan(0.2)
  })
})
