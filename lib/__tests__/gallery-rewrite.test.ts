import { describe, expect, it, vi } from "vitest"
import { AIOutputError, type AIProvider } from "@/lib/ai/types"
import {
  ANSWER_MODELS,
  asTestPrompt,
  buildRewritePrompt,
  EXAMPLE_SETTINGS,
  FACTS_RULE,
  formatExampleInput,
  maxGalleryPromptCostUsd,
  nameKey,
  REWRITE_SYSTEM,
  rewriteGallery,
  rewriteOne,
  rewriteProblems,
  type GalleryRow,
  type Rewrite,
  type RewriteBrief,
} from "@/lib/gallery-rewrite"
import { packTestCase, parseExampleInput } from "@/lib/pack-tests"
import type { CaseOutcome } from "@/lib/prompt-tests/run"

const row = (id: string, category = "Made up"): GalleryRow & { category: string } => ({
  id,
  title: `Labels - Analyze #${id}`,
  prompt_text: "Act as a senior specialist. Make labels for [BUSINESS/PROJECT].",
  use_case: "labels",
  tags: ["labels", "analyze"],
  category,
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
  exampleName: "Quince & Kettle",
  exampleValues: [
    { name: "PRODUCT", value: "plum jam; no added sugar" },
    { name: "MARKET", value: "the Saturday market." },
  ],
  ...over,
})
/** A rewrite that clashes with no other: its own title and example name. */
const numbered = (n: number) => good({ title: `Jar label number ${n}`, exampleName: `Name${n} Jams` })
const swap = (from: string, to: string) => good({ promptText: good().promptText.replace(from, to) })
const none = { taken: [], usedNames: [] }
const brief: RewriteBrief = { ...none, setting: "a florist" }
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
    expect(rewriteProblems(good(), none)).toEqual([])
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
    ["an example with no name", good({ exampleName: " " }), /no name/],
  ])("rejects %s", (_name, rewrite, message) => {
    expect(rewriteProblems(rewrite, none).join("\n")).toMatch(message)
  })

  it("allows [ADD: ...] in the prompt", () => {
    expect(rewriteProblems(swap("Short and plain.", "Short. Mark gaps as [ADD: price]."), none)).toEqual([])
  })

  it("rejects a title another prompt in the category has, and an example name that's already used", () => {
    const taken = [{ title: "jar label from a Recipe", description: null }]
    expect(rewriteProblems(good(), { taken, usedNames: [] }).join()).toMatch(/has this title/)
    expect(rewriteProblems(good(), { taken: [], usedNames: ["quince and kettle", "QUINCE & kettle"] }).join()).toMatch(/is already used/)
    // Sharing a first word is fine.
    expect(rewriteProblems(good(), { taken: [], usedNames: ["Quince Tree Bakery", "Kettle & Quince"] })).toEqual([])
    expect(nameKey("  The Harbor-Loaf! ")).toBe("the harbor loaf")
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
    expect(buildRewritePrompt(row("1"), "Made up", brief)).toContain("Category: Made up\nTopic: labels\nAngle: analyze")
    expect(REWRITE_SYSTEM).toContain(FACTS_RULE)
  })

  it("lists what the category already has, the example's setting and the names to avoid", () => {
    const text = buildRewritePrompt(row("1"), "Made up", {
      taken: [{ title: "Shelf tag", description: "Writes a shelf tag." }, { title: "Gift note", description: null }],
      setting: "a florist",
      usedNames: ["Quince & Kettle", "Bramble Row"],
    })
    expect(text).toContain("- Shelf tag: Writes a shelf tag.\n- Gift note\n")
    expect(text).toContain("Set the example in: a florist")
    expect(text).toContain("Names already used in other examples: Quince & Kettle, Bramble Row")
  })

  it("has enough settings that none repeats inside a category of 18", () => {
    expect(new Set(EXAMPLE_SETTINGS).size).toBe(EXAMPLE_SETTINGS.length)
    expect(EXAMPLE_SETTINGS.length).toBeGreaterThanOrEqual(36)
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
    const attempt = await rewriteOne({ row: row("1"), category: "Made up", brief, provider: provider(generate as never), log })
    expect(attempt).toEqual({ rewrite: good(), error: null, costUsd: 0.02 })
    expect(log).toHaveBeenCalledWith(expect.objectContaining({ userId: null, feature: "gallery_rewrite", outputTokens: 20 }))
  })

  it("still logs what a failed call cost", async () => {
    const log = vi.fn(async () => 0.01)
    const generate = async () => {
      throw new AIOutputError("bad shape", { inputTokens: 10, outputTokens: 20, latencyMs: 5 })
    }
    const attempt = await rewriteOne({ row: row("1"), category: "Made up", brief, provider: provider(generate as never), log })
    expect(attempt).toEqual({ rewrite: null, error: "bad shape", costUsd: 0.01 })
    expect(log).toHaveBeenCalledWith(expect.objectContaining({ error: "bad shape", outputTokens: 20 }))
  })
})

describe("rewriteGallery", () => {
  type Options = Parameters<typeof rewriteGallery>[0]
  const run = (over: Partial<Options> = {}) => {
    let n = 0
    const save = vi.fn<Options["save"]>(async () => {})
    const test = vi.fn<Options["test"]>(async () => outcome(8))
    const rewrite = vi.fn<Options["rewrite"]>(async () => ({ rewrite: numbered(++n), error: null, costUsd: 0.02 }))
    const opts = { rows: [row("1"), row("2")], budgetUsd: 20, alreadySpentUsd: 0, rewrite, test, save, ...over }
    return { save, test, rewrite, done: rewriteGallery(opts) }
  }

  it("answers on both models and saves the better answer with its score", async () => {
    const { save, test, done } = run({
      test: async (_prompt, _case, model) => ({ ...outcome(model === ANSWER_MODELS[1] ? 9 : 6), output: model }),
    })
    const summary = await done
    expect(summary.results.map((r) => r.status)).toEqual(["saved", "saved"])
    expect(summary.spentUsd).toBeCloseTo(0.08)
    expect(save).toHaveBeenCalledWith(
      row("1"),
      expect.objectContaining({ title: "Jar label number 1" }),
      { model: ANSWER_MODELS[1], output: ANSWER_MODELS[1], score: 9 }
    )
    expect(test).not.toHaveBeenCalled()
  })

  it("tells each rewrite what the category already has, including rewrites saved earlier in the run", async () => {
    const { rewrite, done } = run({
      rows: [row("1"), row("2"), row("3", "Other")],
      taken: new Map([["Made up", [{ title: "Shelf tag", description: null }]]]),
      usedNames: ["Bramble Row"],
    })
    await done
    const briefFor = (id: string) => rewrite.mock.calls.find(([r]) => r.id === id)![2]
    expect(briefFor("1").taken.map((p) => p.title)).toEqual(["Shelf tag"])
    expect(briefFor("2").taken.map((p) => p.title)).toEqual(["Shelf tag", "Jar label number 1"])
    expect(briefFor("2").usedNames).toContain("Name1 Jams")
    expect(briefFor("3").taken).toEqual([])
    expect(new Set(["1", "2", "3"].map((id) => briefFor(id).setting)).size).toBe(3)
  })

  it("asks once more when a rewrite is refused, then leaves the row alone", async () => {
    const same = vi.fn<Options["rewrite"]>(async () => ({ rewrite: good(), error: null, costUsd: 0.02 }))
    const { save, done } = run({ rewrite: same })
    const summary = await done
    expect(summary.results.map((r) => r.status)).toEqual(["saved", "invalid"])
    expect(summary.results[1].problems.join()).toMatch(/has this title/)
    expect(summary.results[1].costUsd).toBeCloseTo(0.04)
    expect(same).toHaveBeenCalledTimes(3)
    expect(save).toHaveBeenCalledTimes(1)
  })

  it("saves the second try when it passes", async () => {
    let n = 0
    const { done } = run({
      rows: [row("1")],
      rewrite: async () => ({ rewrite: n++ === 0 ? good({ title: "Labels - Analyze #1" }) : good(), error: null, costUsd: 0.02 }),
    })
    expect((await done).results[0]).toMatchObject({ status: "saved", costUsd: 0.06 })
  })

  it("redoes a prompt without counting its own old version as taken, and keeps the old one unless told the new is better", async () => {
    const current = { title: "Jar label from a recipe", description: null, score: 5 }
    const other = { title: "Shelf tag", description: null }
    const redo = (score: number) =>
      run({
        rows: [{ ...row("1"), current, setting: "a florist" }],
        taken: new Map([["Made up", [current, other]]]),
        rewrite: vi.fn<Options["rewrite"]>(async () => ({ rewrite: good(), error: null, costUsd: 0.02 })),
        test: async () => outcome(score),
        keep: (job, best) => best.score > (job.current?.score ?? -1),
      })
    const worse = redo(5)
    expect((await worse.done).results[0]).toMatchObject({ status: "not_better", setting: "a florist" })
    expect(worse.save).not.toHaveBeenCalled()
    const better = redo(6)
    expect((await better.done).results[0].status).toBe("saved")
    expect(better.save).toHaveBeenCalledTimes(1)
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

  it("leaves a row alone when the model fails or no answer has a score", async () => {
    const failed = run({ rewrite: async () => ({ rewrite: null, error: "down", costUsd: 0 }) })
    expect((await failed.done).results[0]).toMatchObject({ status: "rewrite_failed", problems: ["down"] })
    const unscored = run({ test: async () => outcome(null) })
    expect((await unscored.done).results[0].status).toBe("unscored")
    expect(failed.save).not.toHaveBeenCalled()
    expect(unscored.save).not.toHaveBeenCalled()
  })

  it("counts earlier runs and stops before the budget, not after", async () => {
    const most = maxGalleryPromptCostUsd(row("1"), "Made up")
    const fitsOne = run({ budgetUsd: 10 + most * 1.5, alreadySpentUsd: 10, test: async () => outcome(8, most / 2) })
    const summary = await fitsOne.done
    expect(summary.results).toHaveLength(1)
    expect(summary.notRun).toEqual(["Labels - Analyze #2"])

    const fitsNone = run({ budgetUsd: 20, alreadySpentUsd: 20 - most / 2 })
    expect((await fitsNone.done).results).toHaveLength(0)
    expect(fitsNone.rewrite).not.toHaveBeenCalled()
  })

  it("stops buying when a save fails", async () => {
    const { rewrite, done } = run({
      rows: ["1", "2", "3", "4", "5"].map((id) => row(id, `Category ${id}`)),
      save: async () => {
        throw new Error("database down")
      },
    })
    await expect(done).rejects.toThrow("database down")
    expect(rewrite.mock.calls.length).toBeLessThan(5)
  })

  it("can't cost more than about 40 cents a prompt at the very worst", () => {
    expect(maxGalleryPromptCostUsd(row("1"), "Made up")).toBeLessThan(0.45)
  })
})
