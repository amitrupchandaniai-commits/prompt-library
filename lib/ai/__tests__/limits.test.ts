import { beforeEach, describe, expect, it, vi } from "vitest"

const state = vi.hoisted(() => ({
  entitlements: { data: [] as object[] | null, error: null as unknown },
  rpc: vi.fn(),
  writes: [] as string[],
}))

vi.mock("server-only", () => ({}))
vi.mock("@/lib/supabase/service", () => ({
  createServiceClient: () => {
    const query = { select: () => query, eq: () => query, is: () => query, gt: () => query, limit: async () => state.entitlements }
    const write = (kind: string) => () => ({
      eq: async (_: string, id: string) => {
        state.writes.push(`${kind} ${id}`)
        return { error: null }
      },
    })
    return { rpc: state.rpc, from: () => ({ ...query, update: write("finish"), delete: write("remove") }) }
  },
}))

import { failedCallUsage, finishAiRun, limitsFor, siteDailyCapUsd, startAiRun, startSiteAiRun } from "../limits"
import { AIOutputError } from "../types"

const user = { id: "u", email: "a@example.com", app_metadata: {} }
const demo = { id: "d", email: "d@example.com", app_metadata: { is_demo: true } }
const refuse = (result: object) => state.rpc.mockResolvedValue({ data: result, error: null })

beforeEach(() => {
  vi.unstubAllEnvs()
  vi.spyOn(console, "error").mockImplementation(() => {})
  state.entitlements = { data: [], error: null }
  state.writes = []
  state.rpc.mockReset().mockResolvedValue({ data: { run_id: "r1" }, error: null })
})

describe("limits per plan", () => {
  it("free is 5 runs and $0.50 a month, Pro $3 a month, demo $0.25 a day", () => {
    const now = new Date("2026-12-16T23:30:00Z")
    const month = new Date("2026-12-01T00:00:00Z")
    expect(limitsFor("free", now)).toMatchObject({ runLimit: 5, capUsd: 0.5, since: month })
    expect(limitsFor("pro", now)).toMatchObject({ runLimit: null, capUsd: 3, since: month })
    expect(limitsFor("demo", now)).toMatchObject({ runLimit: null, capUsd: 0.25, since: new Date("2026-12-16T00:00:00Z") })
  })

  it("picks the plan from the account", async () => {
    await startAiRun(user, "prompt_builder", 0.02)
    expect(state.rpc.mock.calls[0][1]).toMatchObject({ p_run_limit: 5, p_user_cap: 0.5, p_max_cost: 0.02, p_site_cap: 5 })
    state.entitlements.data = [{ id: "e" }]
    await startAiRun(user, "prompt_builder", 0.02)
    expect(state.rpc.mock.calls[1][1]).toMatchObject({ p_run_limit: null, p_user_cap: 3 })
    await startAiRun(demo, "prompt_builder", 0.02)
    expect(state.rpc.mock.calls[2][1]).toMatchObject({ p_run_limit: null, p_user_cap: 0.25 })
  })

  it("checks Prompt Scout against the site-wide cap only", async () => {
    await startSiteAiRun(user, "prompt_scout", 0.25)
    expect(state.rpc.mock.calls[0][1]).toMatchObject({ p_run_limit: null, p_user_cap: null })
  })

  it("reads the site-wide cap from the environment, ignoring nonsense", () => {
    for (const [value, cap] of [["8", 8], ["0", 0], ["", 5], ["lots", 5], ["-1", 5]] as const) {
      vi.stubEnv("SITE_DAILY_AI_CAP_USD", value)
      expect(siteDailyCapUsd()).toBe(cap)
    }
  })
})

describe("startAiRun", () => {
  it("explains each limit", async () => {
    refuse({ reason: "run_limit" })
    expect((await startAiRun(user, "x", 0.1)).error).toMatch(/all 5 of this month's free AI runs. Upgrade to Pro/)
    refuse({ reason: "user_cap", left_usd: 0.05 })
    expect((await startAiRun(user, "x", 0.1)).error).toMatch(/could cost up to \$0\.10, but you have \$0\.05 of this month's/)
    refuse({ reason: "user_cap", left_usd: 0 })
    expect((await startAiRun(demo, "x", 0.1)).error).toBe("You've reached today's AI usage limit. Please try again tomorrow.")
    refuse({ reason: "site_cap" })
    expect((await startAiRun(user, "x", 0.1)).error).toMatch(/whole site/)
  })

  it("blocks the run if a limit can't be checked", async () => {
    state.rpc.mockResolvedValue({ data: null, error: "down" })
    expect((await startAiRun(user, "x", 0.1)).error).toMatch(/couldn't be checked/)
    expect((await startSiteAiRun(user, "x", 0.1)).error).toMatch(/couldn't be checked/)
    state.rpc.mockResolvedValue({ data: null, error: null })
    expect((await startAiRun(user, "x", 0.1)).error).toMatch(/couldn't be checked/)
    state.entitlements = { data: null, error: "down" }
    refuse({ run_id: "r1" })
    expect((await startAiRun(user, "x", 0.1)).error).toMatch(/couldn't be checked/)
  })
})

it("counts a run only if it gave a result", async () => {
  await finishAiRun("r1", true)
  await finishAiRun("r2", false)
  expect(state.writes).toEqual(["finish r1", "remove r2"])
})

it("logs the tokens of a billed call whose answer was unusable", () => {
  const usage = { inputTokens: 10, outputTokens: 20, latencyMs: 5 }
  expect(failedCallUsage(new AIOutputError("cut off", usage))).toEqual(usage)
  expect(failedCallUsage(new Error("offline"))).toEqual({ inputTokens: 0, outputTokens: 0, latencyMs: 0 })
})
