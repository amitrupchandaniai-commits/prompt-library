import { beforeEach, describe, expect, it, vi } from "vitest"

const state = vi.hoisted(() => ({
  refuse: "",
  filters: {} as Record<string, string>,
  started: [] as unknown[][],
  finished: [] as unknown[][],
  logged: [] as Record<string, unknown>[],
  generateText: vi.fn(),
}))

vi.mock("server-only", () => ({}))
vi.mock("@/lib/dal", () => ({ requireSession: async () => ({ id: "u", email: "a@example.com", app_metadata: {} }) }))
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({
    from: () => {
      const q = {
        select: () => q,
        eq: (column: string, value: string) => {
          state.filters[column] = value
          return q
        },
        maybeSingle: async () => ({ data: state.filters.id === "mine" && state.filters.user_id === "u" ? { id: "mine" } : null }),
      }
      return q
    },
  }),
}))
// The limits themselves are tested in lib/ai/__tests__/limits.test.ts and migration-0022.test.ts.
vi.mock("@/lib/ai/limits", async (original) => ({
  ...(await original<typeof import("@/lib/ai/limits")>()),
  startAiRun: async (...args: unknown[]) => {
    state.started.push(args)
    return state.refuse ? { error: state.refuse } : { runId: "r1" }
  },
  finishAiRun: async (...args: unknown[]) => {
    state.finished.push(args)
  },
}))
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
  state.refuse = ""
  state.started = []
  state.finished = []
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

  it("links a call to the prompt only if it's the user's own", async () => {
    await runPromptTest("Hi", ["claude-haiku-5-5"], "mine")
    await runPromptTest("Hi", ["claude-haiku-5-5"], "someone-elses")
    await runPromptTest("Hi", ["claude-haiku-5-5"])
    expect(state.logged.map((row) => row.prompt_id)).toEqual(["mine", null, null])
  })

  it("reserves one run with its maximum cost, and counts it when there's an answer", async () => {
    await runPromptTest("Hi", ["claude-haiku-5-5", "claude-opus-5-5"])
    expect(state.started).toHaveLength(1)
    expect(state.started[0][1]).toBe("prompt_tester")
    expect(state.started[0][2]).toBeCloseTo(0.084, 3)
    expect(state.finished).toEqual([["r1", true]])
  })

  it("makes no call when a limit refuses the run", async () => {
    state.refuse = "Limit reached"
    expect((await runPromptTest("Hi", ["claude-haiku-5-5"])).error).toBe("Limit reached")
    expect(state.generateText).not.toHaveBeenCalled()
    expect(state.finished).toEqual([])
  })

  it("doesn't count a run in which every model failed", async () => {
    state.generateText.mockRejectedValue(new Error("overloaded"))
    await runPromptTest("Hi", ["claude-haiku-5-5"])
    expect(state.finished).toEqual([["r1", false]])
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
