import { beforeEach, describe, expect, it, vi } from "vitest"

const rpc = vi.fn()
vi.mock("server-only", () => ({}))
vi.mock("@/lib/supabase/service", () => ({ createServiceClient: () => ({ rpc }) }))

import { GET as searchRoute } from "@/app/api/library/route"
import { GET as promptRoute, POST as useRoute } from "@/app/api/library/[id]/route"
import { POST as mcpRoute } from "@/app/api/mcp/route"
import { config } from "@/proxy"
import { parseLibraryId } from "../library"
import { generateApiToken, hashApiToken } from "../tokens"

const USER = "00000000-0000-4000-8000-000000000002"
const ID = "00000000-0000-4000-8000-0000000000b1"
const TOKEN = "pl_made-up-for-tests"
const ROW = {
  kind: "prompt", id: ID, title: "Reply", description: null, source: "My library",
  prompt_text: "Write to {{name}}", example_input: null, tip: null, updated_at: "2026-01-01",
}

let tokenResult: { data: unknown; error: unknown }
let row: typeof ROW | null
let recordUse: () => Promise<{ data: unknown; error: unknown }>

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {})
  tokenResult = { data: { user_id: USER, allowed: true, retry_after: 60 }, error: null }
  row = ROW
  recordUse = () => Promise.resolve({ data: true, error: null })
  rpc.mockReset().mockImplementation((name: string) => {
    if (name === "use_api_token") return Promise.resolve(tokenResult)
    if (name === "record_prompt_use") return recordUse()
    if (name === "search_readable_prompts") return Promise.resolve({ data: [ROW], error: null })
    const query = { eq: () => query, maybeSingle: () => Promise.resolve({ data: row, error: null }) }
    return query
  })
})

const request = (path: string, authorization: string | null = `Bearer ${TOKEN}`, init: RequestInit = {}) =>
  new Request(`https://example.com${path}`, {
    ...init,
    headers: { ...(init.headers as Record<string, string>), ...(authorization ? { Authorization: authorization } : {}) },
  })
const readPrompt = (id: string) => promptRoute(request(`/api/library/${id}`), { params: Promise.resolve({ id }) })

async function callMcp(method: string, params: object = {}, authorization?: string | null) {
  const response = await mcpRoute(
    request("/api/mcp", authorization, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    })
  )
  const text = await response.text()
  const data = text.startsWith("{") ? text : (text.split("\n").find((line) => line.startsWith("data: {")) ?? "data: {}").slice(6)
  return { status: response.status, body: JSON.parse(data) }
}

describe("access tokens", () => {
  it("are long, random and stored only as a hash", async () => {
    expect(generateApiToken()).toMatch(/^pl_[\w-]{43}$/)
    expect(generateApiToken()).not.toBe(generateApiToken())
    await searchRoute(request("/api/library"))
    expect(rpc).toHaveBeenCalledWith("use_api_token", { p_token_hash: hashApiToken(TOKEN), p_per_minute: 60 })
    expect(JSON.stringify(rpc.mock.calls)).not.toContain(TOKEN)
  })

  it.each([null, "Bearer", "Basic pl_x", "Bearer something-else"])("refuses %s without asking the database", async (header) => {
    const response = await searchRoute(request("/api/library", header))
    expect(response.status).toBe(401)
    expect(rpc).not.toHaveBeenCalled()
  })

  it.each([
    ["a revoked token", { data: null, error: null }, 401],
    ["too many requests", { data: { user_id: USER, allowed: false, retry_after: 12 }, error: null }, 429],
    ["a token that can't be checked", { data: null, error: { message: "down" } }, 503],
  ])("refuses %s on every route, before reading anything", async (_name, result, status) => {
    tokenResult = result
    const responses = [await searchRoute(request("/api/library")), await readPrompt(`prompt:${ID}`)]
    for (const response of responses) expect(response.status).toBe(status)
    expect((await callMcp("tools/list")).status).toBe(status)
    if (status === 429) expect(responses[0].headers.get("Retry-After")).toBe("12")
    expect(rpc.mock.calls.every(([name]) => name === "use_api_token")).toBe(true)
  })
})

describe("extension API", () => {
  it("searches as the token's owner", async () => {
    const response = await searchRoute(request("/api/library?q=reply%20now"))
    expect(await response.json()).toEqual({
      prompts: [{ id: `prompt:${ID}`, title: "Reply", description: null, source: "My library" }],
    })
    expect(rpc).toHaveBeenCalledWith("search_readable_prompts", { p_user_id: USER, p_query: "reply now", p_limit: 20 })
  })

  it("reads one prompt, with its ID encoded or not", async () => {
    for (const id of [`prompt:${ID}`, `prompt%3A${ID}`]) {
      expect((await (await readPrompt(id)).json()).prompt).toMatchObject({ text: "Write to {{name}}", variables: ["NAME"] })
    }
  })

  it("answers 404 for a prompt the user can't read, or a bad id", async () => {
    row = null
    expect((await readPrompt(`pack:${ID}`)).status).toBe(404)
    expect((await readPrompt("nonsense")).status).toBe(404)
    expect((await readPrompt("%")).status).toBe(404)
  })

  it("counts a use when the extension inserts a prompt, but not when it only opens one", async () => {
    await readPrompt(`pack:${ID}`)
    expect(rpc).not.toHaveBeenCalledWith("record_prompt_use", expect.anything())
    const response = await useRoute(request(`/api/library/pack:${ID}`), { params: Promise.resolve({ id: `pack:${ID}` }) })
    expect(response.status).toBe(204)
    expect(rpc).toHaveBeenCalledWith("record_prompt_use", { p_user_id: USER, p_kind: "pack", p_id: ID, p_action: "extension" })
  })

  it("accepts only its own ids", () => {
    expect(parseLibraryId(`pack:${ID}`)).toEqual({ kind: "pack", uuid: ID })
    for (const id of ["", ID, `other:${ID}`, `pack:${ID}'`, "pack:1"]) expect(parseLibraryId(id)).toBeNull()
  })
})

describe("MCP server", () => {
  it("connects and lists two read-only tools", async () => {
    const hello = await callMcp("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "test", version: "1" },
    })
    expect(hello.status).toBe(200)
    expect(hello.body.result.serverInfo.name).toBe("prompt-library")

    const { tools } = (await callMcp("tools/list")).body.result
    expect(tools.map((tool: { name: string }) => tool.name)).toEqual(["search_prompts", "get_prompt"])
    expect(tools.every((tool: { annotations: { readOnlyHint: boolean } }) => tool.annotations.readOnlyHint)).toBe(true)
  })

  it("searches and reads as the token's owner", async () => {
    const found = await callMcp("tools/call", { name: "search_prompts", arguments: { query: "reply" } })
    expect(JSON.parse(found.body.result.content[0].text).prompts[0].id).toBe(`prompt:${ID}`)
    const read = await callMcp("tools/call", { name: "get_prompt", arguments: { id: `prompt:${ID}` } })
    expect(JSON.parse(read.body.result.content[0].text).text).toBe("Write to {{name}}")
    expect(rpc).toHaveBeenCalledWith("readable_prompts", { p_user_id: USER })
  })

  it("counts reading a prompt as a use, and still answers if counting fails", async () => {
    recordUse = () => Promise.reject(new Error("down"))
    const { body } = await callMcp("tools/call", { name: "get_prompt", arguments: { id: `prompt:${ID}` } })
    expect(body.result.isError).toBeFalsy()
    expect(rpc).toHaveBeenCalledWith("record_prompt_use", { p_user_id: USER, p_kind: "prompt", p_id: ID, p_action: "mcp" })
  })

  it("says so when there's no such prompt", async () => {
    row = null
    const { body } = await callMcp("tools/call", { name: "get_prompt", arguments: { id: `prompt:${ID}` } })
    expect(body.result.isError).toBe(true)
    expect(rpc).not.toHaveBeenCalledWith("record_prompt_use", expect.anything())
  })
})

it("the session check skips these routes and no others", () => {
  const matches = (path: string) => new RegExp(`^${config.matcher[0]}$`).test(path)
  for (const path of ["/api/mcp", "/api/library", "/api/library/prompt:1"]) expect(matches(path)).toBe(false)
  for (const path of ["/settings", "/library", "/api/other", "/"]) expect(matches(path)).toBe(true)
})
