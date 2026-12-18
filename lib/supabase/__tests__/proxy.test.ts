import { describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const state = vi.hoisted(() => ({ user: null as object | null }))

vi.mock("@supabase/ssr", () => ({
  createServerClient: () => ({ auth: { getUser: async () => ({ data: { user: state.user } }) } }),
}))

import { updateSession } from "../proxy"

const visit = (path: string) => updateSession(new NextRequest(`https://example.com${path}`))

describe("updateSession", () => {
  it("lets signed-out visitors read the terms and refund policy", async () => {
    state.user = null
    for (const path of ["/terms", "/refunds", "/privacy"]) {
      expect((await visit(path)).headers.get("location")).toBeNull()
    }
  })

  it("still sends signed-out visitors to the login page everywhere else", async () => {
    state.user = null
    expect((await visit("/pricing")).headers.get("location")).toBe("https://example.com/login?next=%2Fpricing")
  })
})
