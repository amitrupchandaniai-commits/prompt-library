import { afterEach, describe, expect, it, vi } from "vitest"
import { isDemoUser } from "@/lib/demo"

describe("isDemoUser", () => {
  afterEach(() => vi.unstubAllEnvs())

  it("is true when app_metadata.is_demo is set", () => {
    expect(isDemoUser({ email: "x@example.com", app_metadata: { is_demo: true } })).toBe(true)
  })

  it("falls back to DEMO_USER_EMAIL, case-insensitively", () => {
    vi.stubEnv("DEMO_USER_EMAIL", "Demo@Example.com")
    expect(isDemoUser({ email: "demo@example.com", app_metadata: {} })).toBe(true)
  })

  it("is false for other users", () => {
    vi.stubEnv("DEMO_USER_EMAIL", "demo@example.com")
    expect(isDemoUser({ email: "amit@example.com", app_metadata: {} })).toBe(false)
    expect(isDemoUser(null)).toBe(false)
  })

  it("is false when DEMO_USER_EMAIL is unset and no flag", () => {
    vi.stubEnv("DEMO_USER_EMAIL", "")
    expect(isDemoUser({ email: "", app_metadata: {} })).toBe(false)
  })
})
