import { beforeEach, expect, it, vi } from "vitest"

const rpc = vi.fn()
let user: { id: string; app_metadata: Record<string, unknown> }

vi.mock("server-only", () => ({}))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("@/lib/dal", () => ({ requireSession: async () => user }))
vi.mock("@/lib/supabase/service", () => ({ createServiceClient: () => ({ rpc }) }))

import { needsImproving } from "@/lib/feedback"
import { ratePromptResult, recordCopy, undoRating } from "../feedback-actions"

const ID = "00000000-0000-4000-8000-0000000000b1"

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {})
  user = { id: "user-1", app_metadata: {} }
  rpc.mockReset().mockResolvedValue({ data: "vote-1", error: null })
})

it("saves a rating for the signed-in user", async () => {
  expect(await ratePromptResult(`pack:${ID}`, false)).toEqual({ voteId: "vote-1" })
  expect(rpc).toHaveBeenCalledWith("vote_on_prompt", { p_user_id: "user-1", p_kind: "pack", p_id: ID, p_is_up: false })
})

it("refuses the demo account and bad ids without calling the database", async () => {
  expect((await ratePromptResult("nonsense", true)).error).toBeTruthy()
  expect((await undoRating(`prompt:${ID}`, "nonsense")).error).toBeTruthy()
  user = { id: "demo", app_metadata: { is_demo: true } }
  expect((await ratePromptResult(`prompt:${ID}`, true)).error).toMatch(/demo/)
  expect(rpc).not.toHaveBeenCalled()
})

it("reports a rating that wasn't saved, but never a copy that wasn't counted", async () => {
  rpc.mockResolvedValue({ data: null, error: { message: "down" } })
  expect((await ratePromptResult(`prompt:${ID}`, true)).error).toBeTruthy()
  await expect(recordCopy(`prompt:${ID}`)).resolves.toBeUndefined()
})

it("flags a prompt at three thumbs down", () => {
  expect([undefined, { thumbsDown: 2 }, { thumbsDown: 3 }].map(needsImproving)).toEqual([false, false, true])
})
