import { beforeEach, describe, expect, it, vi } from "vitest"

const state = vi.hoisted(() => ({
  entitlements: [] as { pack_id: string | null; edition: string; expires_at: string | null }[],
  style: null as { samples: string[]; profile: string; updated_at: string } | null,
  styleReads: 0,
}))

vi.mock("server-only", () => ({}))
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: (table: string) => {
      const query = {
        select: () => query,
        eq: () => query,
        is: async () => ({ data: state.entitlements, error: null }),
        maybeSingle: async () => {
          if (table === "writing_styles") state.styleReads++
          return { data: state.style, error: null }
        },
      }
      return query
    },
  }),
}))

import { getStyleSwitch, styleProfileFor } from "../writing-style"

const PRO = { pack_id: null, edition: "kit", expires_at: null }
const STYLE = { samples: ["A sample."], profile: "Short, plain sentences.", updated_at: "2026-12-19T00:00:00Z" }

const form = (on: boolean) => {
  const data = new FormData()
  if (on) data.set("writeInMyStyle", "on")
  return data
}

beforeEach(() => {
  state.entitlements = [PRO]
  state.style = STYLE
  state.styleReads = 0
})

describe("styleProfileFor", () => {
  it("gives a Pro user's profile when the switch is on", async () => {
    expect(await styleProfileFor("u1", form(true))).toBe("Short, plain sentences.")
  })

  it("gives nothing when the switch is off", async () => {
    expect(await styleProfileFor("u1", form(false))).toBeNull()
    expect(state.styleReads).toBe(0)
  })

  it("gives nothing to a free user who sends the switch by hand, even with a stored profile", async () => {
    state.entitlements = []
    expect(await styleProfileFor("u1", form(true))).toBeNull()
    expect(state.styleReads).toBe(0)
  })

  it("gives nothing once Pro has run out", async () => {
    state.entitlements = [{ ...PRO, expires_at: "2020-01-01T00:00:00Z" }]
    expect(await styleProfileFor("u1", form(true))).toBeNull()
  })

  it("gives nothing when a Pro user has no profile yet", async () => {
    state.style = null
    expect(await styleProfileFor("u1", form(true))).toBeNull()
  })
})

describe("getStyleSwitch", () => {
  it("is locked for a free user", async () => {
    state.entitlements = []
    expect(await getStyleSwitch("u1")).toEqual({ isPro: false, hasStyle: false })
  })

  it("asks a Pro user with no profile to add one", async () => {
    state.style = null
    expect(await getStyleSwitch("u1")).toEqual({ isPro: true, hasStyle: false })
  })

  it("is ready for a Pro user with a profile", async () => {
    expect(await getStyleSwitch("u1")).toEqual({ isPro: true, hasStyle: true })
  })
})
