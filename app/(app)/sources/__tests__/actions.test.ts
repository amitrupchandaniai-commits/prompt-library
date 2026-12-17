import { beforeEach, expect, it, vi } from "vitest"

const { discoverSource, assertSafePublicUrl, insert } = vi.hoisted(() => ({
  discoverSource: vi.fn(),
  assertSafePublicUrl: vi.fn(),
  insert: vi.fn(),
}))
let existing: { url: string }[]

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("@/lib/dal", () => ({ requireAdmin: async () => ({ id: "admin" }) }))
vi.mock("@/lib/audit", () => ({ logAuditEvent: vi.fn() }))
vi.mock("@/lib/scout/discover", () => ({ discoverSource }))
vi.mock("@/lib/security/safe-url", () => {
  class UnsafeUrlError extends Error {}
  return { UnsafeUrlError, assertSafePublicUrl }
})
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => {
    const query = { in: () => query, then: (done: (value: unknown) => void) => done({ data: existing, error: null }) }
    return { from: () => ({ select: () => query, insert }) }
  },
}))

import { UnsafeUrlError } from "@/lib/security/safe-url"
import { addSources, findSources } from "../actions"

const found = (url: string) => ({ name: "Blog", url, type: "rss" as const })

beforeEach(() => {
  existing = []
  insert.mockReset().mockResolvedValue({ error: null })
  assertSafePublicUrl.mockReset().mockResolvedValue(new URL("https://a.example"))
  discoverSource.mockReset().mockImplementation(async (input: string) => ({ ...found(`https://${input}/feed`), latest: [] }))
})

it("looks up several addresses at once and reports each one", async () => {
  existing = [{ url: "https://old.example/feed" }]
  discoverSource.mockImplementationOnce(async () => Promise.reject(new Error("No feed found")))
  const result = await findSources("bad.example\n new.example  old.example\nnew.example")
  expect("results" in result && result.results.map((r) => r.error ?? r.source?.url)).toEqual([
    "No feed found",
    "https://new.example/feed",
    "Already in your sources.",
  ])
  expect(insert).not.toHaveBeenCalled()
})

it("takes at most 10 addresses", async () => {
  expect(await findSources(Array.from({ length: 11 }, (_, i) => `s${i}.example`).join("\n"))).toHaveProperty("error")
  expect(await findSources("  ")).toHaveProperty("error")
  expect(discoverSource).not.toHaveBeenCalled()
})

it("adds new sources and skips ones already there", async () => {
  existing = [{ url: "https://old.example/feed" }]
  expect(await addSources([found("https://old.example/feed"), found("https://new.example/feed")], 80)).toEqual({ added: 1 })
  expect(insert).toHaveBeenCalledWith([{ ...found("https://new.example/feed"), trust_score: 80 }])
})

it("checks every address again before saving, and saves none if one is unsafe", async () => {
  assertSafePublicUrl.mockResolvedValueOnce(new URL("https://a.example")).mockRejectedValueOnce(new UnsafeUrlError("That address isn't allowed"))
  expect(await addSources([found("https://a.example/feed"), found("https://b.example/feed")], 70)).toEqual({
    error: "Blog: That address isn't allowed",
  })
  expect(await addSources([found("https://a.example/feed")], 101)).toHaveProperty("error")
  expect(await addSources([found("https://a.example/feed")], Number("abc"))).toHaveProperty("error")
  expect(insert).not.toHaveBeenCalled()
})
