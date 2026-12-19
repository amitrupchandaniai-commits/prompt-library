import { beforeEach, describe, expect, it, vi } from "vitest"

const state = vi.hoisted(() => ({
  user: { id: "u1", email: "a@example.com", app_metadata: {} as Record<string, unknown> },
  isPro: true,
  run: { runId: "run1" } as { runId: string } | { error: string },
  generate: vi.fn(),
  startAiRun: vi.fn(),
  finishAiRun: vi.fn(),
  logAiUsage: vi.fn(),
  upsert: vi.fn(),
  deleteEq: vi.fn(),
  providerModel: "",
}))

vi.mock("server-only", () => ({}))
vi.mock("next/cache", () => ({ revalidatePath: () => {} }))
vi.mock("@/lib/dal", () => ({ requireSession: async () => state.user }))
vi.mock("@/lib/queries/writing-style", () => ({ hasPro: async () => state.isPro }))
vi.mock("@/lib/ai", () => ({
  getAIProvider: (name: string, model: string) => {
    state.providerModel = model
    return { name, model, generateStructured: state.generate }
  },
}))
vi.mock("@/lib/ai/limits", () => ({
  startAiRun: state.startAiRun,
  finishAiRun: state.finishAiRun,
  failedCallUsage: () => ({ inputTokens: 0, outputTokens: 0, latencyMs: 0 }),
}))
vi.mock("@/lib/ai/usage", () => ({ logAiUsage: state.logAiUsage }))
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: (table: string) => ({
      upsert: (row: unknown, options: unknown) => state.upsert(table, row, options),
      delete: () => ({ eq: (column: string, value: string) => state.deleteEq(table, column, value) }),
    }),
  }),
}))

import { deleteWritingStyle, saveWritingStyle } from "../style-actions"

const form = (...samples: string[]) => {
  const data = new FormData()
  samples.forEach((sample, i) => data.set(`sample${i + 1}`, sample))
  return data
}

beforeEach(() => {
  vi.clearAllMocks()
  state.user.app_metadata = {}
  state.isPro = true
  state.startAiRun.mockImplementation(async () => ({ runId: "run1" }))
  state.generate.mockResolvedValue({
    data: { profile: "Writes in short, plain sentences. Avoids jargon." },
    provider: "anthropic",
    model: "claude-sonnet-5-5",
    inputTokens: 900,
    outputTokens: 300,
    latencyMs: 1200,
  })
  state.upsert.mockResolvedValue({ error: null })
  state.deleteEq.mockResolvedValue({ error: null })
})

describe("saveWritingStyle", () => {
  it("writes the profile with Sonnet 5.5 and stores only the samples and profile for that user", async () => {
    expect(await saveWritingStyle(undefined, form(" First sample. ", "", "Third sample."))).toEqual({ saved: true })

    expect(state.providerModel).toBe("claude-sonnet-5-5")
    const call = state.generate.mock.calls[0][0]
    expect(call.prompt).toContain("First sample.")
    expect(call.prompt).toContain("Third sample.")
    expect(state.upsert).toHaveBeenCalledWith(
      "writing_styles",
      { user_id: "u1", samples: ["First sample.", "Third sample."], profile: "Writes in short, plain sentences. Avoids jargon." },
      { onConflict: "user_id" }
    )
  })

  it("counts as an AI run against the user's limit and the site cap, and logs what it cost", async () => {
    await saveWritingStyle(undefined, form("A sample."))

    const [user, feature, maxCost] = state.startAiRun.mock.calls[0]
    expect(user).toBe(state.user)
    expect(feature).toBe("writing_style")
    expect(maxCost).toBeGreaterThan(0)
    expect(maxCost).toBeLessThan(0.05)
    expect(state.logAiUsage).toHaveBeenCalledWith(
      expect.objectContaining({ userId: "u1", feature: "writing_style", model: "claude-sonnet-5-5", inputTokens: 900, outputTokens: 300 })
    )
    expect(state.finishAiRun).toHaveBeenCalledWith("run1", true)
  })

  it("makes no AI call when the user is out of AI allowance", async () => {
    state.startAiRun.mockImplementation(async () => ({ error: "You've reached this month's AI usage limit." }))

    expect(await saveWritingStyle(undefined, form("A sample."))).toEqual({
      error: "You've reached this month's AI usage limit.",
    })
    expect(state.generate).not.toHaveBeenCalled()
    expect(state.upsert).not.toHaveBeenCalled()
  })

  it("is refused for a free user before anything is spent", async () => {
    state.isPro = false

    expect(await saveWritingStyle(undefined, form("A sample."))).toEqual({ error: "Write in my style is a Pro feature." })
    expect(state.startAiRun).not.toHaveBeenCalled()
    expect(state.generate).not.toHaveBeenCalled()
  })

  it("is refused for the demo account", async () => {
    state.user.app_metadata = { is_demo: true }

    expect((await saveWritingStyle(undefined, form("A sample.")))?.error).toMatch(/demo account/)
    expect(state.startAiRun).not.toHaveBeenCalled()
  })

  it("refuses no samples, and a sample over 1,500 characters, before anything is spent", async () => {
    expect((await saveWritingStyle(undefined, form("", "  ")))?.error).toBe("Paste at least one sample of your own writing.")
    expect((await saveWritingStyle(undefined, form("a".repeat(1501))))?.error).toMatch(/Sample 1 is too long/)
    expect(state.startAiRun).not.toHaveBeenCalled()
  })

  it("stores a profile under 120 words even if the model writes more", async () => {
    state.generate.mockResolvedValue({
      data: { profile: Array.from({ length: 30 }, () => "Uses short plain words here.").join(" ") },
      provider: "anthropic",
      model: "claude-sonnet-5-5",
      inputTokens: 1,
      outputTokens: 1,
      latencyMs: 1,
    })

    await saveWritingStyle(undefined, form("A sample."))
    const stored = state.upsert.mock.calls[0][1].profile as string
    expect(stored.split(" ").length).toBeLessThan(120)
    expect(stored.endsWith("here.")).toBe(true)
  })

  it("logs a failed call, doesn't count it as a run, and stores nothing", async () => {
    state.generate.mockRejectedValue(new Error("overloaded"))

    expect((await saveWritingStyle(undefined, form("A sample.")))?.error).toMatch(/Couldn't write your style profile/)
    expect(state.logAiUsage).toHaveBeenCalledWith(expect.objectContaining({ feature: "writing_style", error: "overloaded" }))
    expect(state.finishAiRun).toHaveBeenCalledWith("run1", false)
    expect(state.upsert).not.toHaveBeenCalled()
  })

  it("says so when the profile can't be saved", async () => {
    state.upsert.mockResolvedValue({ error: { message: "nope" } })
    vi.spyOn(console, "error").mockImplementation(() => {})

    expect((await saveWritingStyle(undefined, form("A sample.")))?.error).toMatch(/couldn't be saved/)
    expect(state.finishAiRun).toHaveBeenCalledWith("run1", false)
  })
})

describe("deleteWritingStyle", () => {
  it("removes the user's own row, which holds both the samples and the profile", async () => {
    expect(await deleteWritingStyle()).toEqual({})
    expect(state.deleteEq).toHaveBeenCalledWith("writing_styles", "user_id", "u1")
  })

  it("still works after Pro has ended", async () => {
    state.isPro = false
    expect(await deleteWritingStyle()).toEqual({})
    expect(state.deleteEq).toHaveBeenCalledTimes(1)
  })

  it("is refused for the demo account", async () => {
    state.user.app_metadata = { is_demo: true }
    expect((await deleteWritingStyle()).error).toMatch(/demo account/)
    expect(state.deleteEq).not.toHaveBeenCalled()
  })
})
