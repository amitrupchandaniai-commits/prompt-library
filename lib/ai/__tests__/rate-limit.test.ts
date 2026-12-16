import { describe, expect, it, vi } from "vitest"
import type { SupabaseClient } from "@supabase/supabase-js"
import type { Database } from "@/types/database.types"

vi.mock("server-only", () => ({}))
import { isUnderDailyAiCap, remainingDailyAiBudgetUsd } from "@/lib/ai/rate-limit"

function client(result: { data?: { cost_usd: number }[]; error?: unknown }) {
  const query = { select: () => query, eq: () => query, gte: async () => ({ data: null, error: null, ...result }) }
  return { from: () => query } as unknown as SupabaseClient<Database>
}
const user = { id: "u", email: "a@example.com", app_metadata: {} }
const demo = { id: "d", email: "d@example.com", app_metadata: { is_demo: true } }

describe("daily AI budget", () => {
  it("is the cap minus today's spend, never below zero", async () => {
    expect(await remainingDailyAiBudgetUsd(client({ data: [{ cost_usd: 0.5 }, { cost_usd: 0.25 }] }), user)).toBeCloseTo(1.25)
    expect(await remainingDailyAiBudgetUsd(client({ data: [{ cost_usd: 5 }] }), user)).toBe(0)
  })

  it("blocks once the cap is reached", async () => {
    expect(await isUnderDailyAiCap(client({ data: [{ cost_usd: 1.99 }] }), user)).toBe(true)
    expect(await isUnderDailyAiCap(client({ data: [{ cost_usd: 2 }] }), user)).toBe(false)
  })

  it("on a query error, stays open for normal users and closes for the demo account", async () => {
    expect(await remainingDailyAiBudgetUsd(client({ error: "x" }), user)).toBe(2)
    expect(await remainingDailyAiBudgetUsd(client({ error: "x" }), demo)).toBe(0)
  })
})
