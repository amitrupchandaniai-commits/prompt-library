import { beforeEach, describe, expect, it, vi } from "vitest"

const state = vi.hoisted(() => ({
  spentToday: 0,
  logged: [] as Record<string, unknown>[],
  generateText: vi.fn(),
}))

vi.mock("server-only", () => ({}))
vi.mock("@/lib/dal", () => ({ requireSession: async () => ({ id: "u", email: "a@example.com", app_metadata: {} }) }))
vi.mock("@/lib/supabase/server", () => {
  const query = {
    select: () => query,
    eq: () => query,
    gte: async () => ({ data: [{ cost_usd: state.spentToday }], error: null }),
  }
  return { createClient: async () => ({ from: () => query }) }
})
// The real logAiUsage runs; only its database client is replaced.
vi.mock("@/lib/supabase/service", () => ({
  createServiceClient: () => ({
    from: (table: string) => ({
      insert: async (row: Record<string, unknown>) => {
        state.logged.push({ table, ...row })
        return { error: null }
      },
    }),
  }),
}))
vi.mock("@/lib/ai", () => ({
  getAIProvider: (name: string, model: string) => ({
    name,
    model,
    generateText: (params: unknown) => state.generateText(model, params),
  }),
}))

import { runPromptTest } from "../actions"

const answer = (model: string, over = {}) => ({
  text: "OK", stopReason: "complete", provider: "anthropic", model, inputTokens: 1000, outputTokens: 1000, latencyMs: 5, ...over,
})

beforeEach(() => {
  state.spentToday = 0
  state.logged = []
  state.generateText.mockReset().mockImplementation(async (model: string) => answer(model))
})

describe("runPromptTest", () => {
  it("logs one priced row per model in ai_usage_log", async () => {
    const { results } = await runPromptTest("Hi", ["claude-haiku-5-5", "claude-sonnet-5-5", "claude-opus-5-5"])
    expect(results?.map((r) => r.text)).toEqual(["OK", "OK", "OK"])
    expect(state.logged).toHaveLength(3)
    const costs = Object.fromEntries(state.logged.map((row) => [row.model, row.cost_usd]))
    expect(costs["claude-haiku-5-5"]).toBeCloseTo(0.0006, 8)
    expect(costs["claude-sonnet-5-5"]).toBeCloseTo(0.012, 8)
    expect(costs["claude-opus-5-5"]).toBeCloseTo(0.024, 8)
    for (const row of state.logged) {
      expect(row).toMatchObject({ table: "ai_usage_log", user_id: "u", feature: "prompt_tester", error: null })
    }
  })

  it("makes no call once today's limit is used up", async () => {
    state.spentToday = 2
    expect((await runPromptTest("Hi", ["claude-haiku-5-5"])).error).toMatch(/today's AI usage limit/)
    expect(state.generateText).not.toHaveBeenCalled()
  })

  it("makes no call when the maximum cost is more than what's left", async () => {
    state.spentToday = 1.95
    expect((await runPromptTest("Hi", ["claude-opus-5-5"])).error).toMatch(/could cost up to \$0\.08, but you have \$0\.05/)
    expect(state.generateText).not.toHaveBeenCalled()
    expect((await runPromptTest("Hi", ["claude-haiku-5-5"])).results).toHaveLength(1)
  })

  it("rejects a model that isn't on the list", async () => {
    expect((await runPromptTest("Hi", ["claude-opus-5"])).error).toBe("Choose a model from the list")
    expect(state.generateText).not.toHaveBeenCalled()
  })

  it("logs a failed call and still returns the other results", async () => {
    state.generateText.mockImplementation(async (model: string) => {
      if (model === "claude-opus-5-5") throw new Error("overloaded")
      return answer(model)
    })
    const { results } = await runPromptTest("Hi", ["claude-haiku-5-5", "claude-opus-5-5"])
    expect(results?.map((r) => r.error)).toEqual([undefined, "overloaded"])
    expect(state.logged.map((row) => row.error).sort()).toEqual([null, "overloaded"].sort())
  })

  it("says when an answer was cut off", async () => {
    state.generateText.mockImplementation(async (model: string) => answer(model, { stopReason: "max_tokens" }))
    expect((await runPromptTest("Hi", ["claude-haiku-5-5"])).results?.[0].note).toMatch(/cut off/)
  })
})
