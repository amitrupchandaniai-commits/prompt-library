import { beforeEach, describe, expect, it, vi } from "vitest"

const state = vi.hoisted(() => ({
  profile: null as string | null,
  generate: vi.fn(),
  startAiRun: vi.fn(),
}))

vi.mock("server-only", () => ({}))
vi.mock("next/cache", () => ({ revalidatePath: () => {} }))
vi.mock("@/lib/dal", () => ({ requireSession: async () => ({ id: "u1", email: "a@example.com", app_metadata: {} }) }))
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }))
vi.mock("@/lib/ai/embed-prompt", () => ({ embedPrompt: async () => {}, embeddableContent: () => "" }))
vi.mock("@/lib/ai", () => ({
  getAIProvider: () => ({ name: "anthropic", model: "claude-sonnet-5", generateStructured: state.generate }),
}))
vi.mock("@/lib/ai/limits", () => ({
  startAiRun: state.startAiRun,
  finishAiRun: async () => {},
  failedCallUsage: () => ({ inputTokens: 0, outputTokens: 0, latencyMs: 0 }),
}))
vi.mock("@/lib/ai/usage", () => ({ logAiUsage: async () => {} }))
// The Pro check behind this is tested in lib/queries/__tests__/writing-style.test.ts.
vi.mock("@/lib/queries/writing-style", () => ({ styleProfileFor: async () => state.profile }))

import { buildPrompt } from "../prompt-builder/actions"
import { improvePrompt } from "../prompt-improver/actions"

const PROFILE = "Writes in short, plain sentences. Avoids jargon."

const form = (fields: Record<string, string>) => {
  const data = new FormData()
  for (const [key, value] of Object.entries(fields)) data.set(key, value)
  return data
}

beforeEach(() => {
  vi.clearAllMocks()
  state.profile = null
  state.startAiRun.mockResolvedValue({ runId: "run1" })
  state.generate.mockResolvedValue({
    data: { title: "T", description: "D", promptText: "P", frameworkAnalysis: undefined },
    provider: "anthropic",
    model: "claude-sonnet-5",
    inputTokens: 1,
    outputTokens: 1,
    latencyMs: 1,
  })
})

describe("Write in my style in Prompt Builder", () => {
  const input = form({ framework: "general", objective: "Write a welcome email" })

  it("adds the profile to the instructions when it applies", async () => {
    state.profile = PROFILE
    await buildPrompt(undefined, input)

    const { system } = state.generate.mock.calls[0][0]
    expect(system).toContain(`<style_profile>\n${PROFILE}\n</style_profile>`)
    expect(system).toContain("WRITING STYLE")
  })

  it("leaves the instructions alone when it doesn't", async () => {
    await buildPrompt(undefined, input)

    const { system } = state.generate.mock.calls[0][0]
    expect(system).not.toContain("style_profile")
    expect(system).not.toContain("WRITING STYLE")
  })

  it("counts the longer instructions in the cost reserved for the run", async () => {
    await buildPrompt(undefined, input)
    state.profile = PROFILE
    await buildPrompt(undefined, input)

    const [plain, styled] = state.startAiRun.mock.calls.map((call) => call[2] as number)
    expect(styled).toBeGreaterThan(plain)
  })
})

describe("Write in my style in Prompt Improver", () => {
  const input = form({ promptText: "Write a welcome email" })

  it("adds the profile to the instructions when it applies", async () => {
    state.profile = PROFILE
    await improvePrompt(undefined, input)

    const { system } = state.generate.mock.calls[0][0]
    expect(system).toContain(`<style_profile>\n${PROFILE}\n</style_profile>`)
    expect(system).toContain("Do not lower any score")
  })

  it("leaves the instructions alone when it doesn't", async () => {
    await improvePrompt(undefined, input)

    expect(state.generate.mock.calls[0][0].system).not.toContain("style_profile")
  })
})
