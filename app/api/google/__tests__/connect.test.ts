import { beforeEach, describe, expect, it, vi } from "vitest"

const state = vi.hoisted(() => ({ admin: false, cookies: new Map<string, string>() }))

vi.mock("server-only", () => ({}))
vi.mock("next/headers", () => ({
  cookies: async () => ({ set: (name: string, value: string) => state.cookies.set(name, value) }),
}))
vi.mock("@/lib/dal", () => ({
  requireAdmin: async () => {
    if (!state.admin) throw new Error("REDIRECT /dashboard")
    return { id: "admin" }
  },
}))
vi.mock("@/lib/google/oauth-client", () => ({
  buildAuthUrl: (s: string) => `https://accounts.google.com/o/oauth2/v2/auth?state=${s}`,
}))

import { GET } from "../connect/route"

const request = new Request("https://example.com/api/google/connect")

beforeEach(() => state.cookies.clear())

describe("GET /api/google/connect", () => {
  it("turns away anyone who isn't the admin before going to Google", async () => {
    state.admin = false
    await expect(GET(request)).rejects.toThrow("REDIRECT /dashboard")
    expect(state.cookies.size).toBe(0)
  })

  it("sends the admin to Google", async () => {
    state.admin = true
    const response = await GET(request)
    expect(response.headers.get("location")).toContain("accounts.google.com")
    expect(state.cookies.has("google_oauth_state")).toBe(true)
  })
})
