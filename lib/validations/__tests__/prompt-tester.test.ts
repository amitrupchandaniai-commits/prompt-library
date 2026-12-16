import { describe, expect, it } from "vitest"
import { MODEL_PRICING } from "@/lib/ai/pricing"
import { AVAILABLE_MODELS, TesterInputSchema } from "@/lib/validations/prompt-tester"

describe("Prompt Tester models", () => {
  it("offers Haiku 5.5, Sonnet 5.5 and Opus 5.5, each with a price", () => {
    expect(AVAILABLE_MODELS.map((m) => m.label)).toEqual(["Claude Haiku 5.5", "Claude Sonnet 5.5", "Claude Opus 5.5"])
    for (const { model } of AVAILABLE_MODELS) expect(MODEL_PRICING[model]).toBeDefined()
  })

  it("rejects unlisted models and an empty selection, and removes duplicates", () => {
    const parse = (models: string[]) => TesterInputSchema.safeParse({ promptText: "Hi", models })
    expect(parse(["claude-opus-5"]).success).toBe(false)
    expect(parse([]).success).toBe(false)
    expect(parse(["claude-haiku-5-5", "claude-haiku-5-5"]).data?.models).toEqual(["claude-haiku-5-5"])
  })
})
