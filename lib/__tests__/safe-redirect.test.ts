import { describe, expect, it } from "vitest"
import { safeRedirect } from "@/lib/safe-redirect"

describe("safeRedirect", () => {
  it("keeps same-origin relative paths", () => {
    expect(safeRedirect("/reset-password")).toBe("/reset-password")
    expect(safeRedirect("/prompts/123?tab=versions")).toBe("/prompts/123?tab=versions")
  })

  it.each([
    "https://evil.com",
    "//evil.com",
    "/\\evil.com",
    "/\t/evil.com",
    "/\n/evil.com",
    "\\\\evil.com",
    "javascript:alert(1)",
    "evil.com",
    "",
  ])("rejects %j", (value) => {
    expect(safeRedirect(value)).toBe("/dashboard")
  })

  it("falls back for non-strings", () => {
    expect(safeRedirect(null)).toBe("/dashboard")
    expect(safeRedirect(undefined)).toBe("/dashboard")
  })
})
