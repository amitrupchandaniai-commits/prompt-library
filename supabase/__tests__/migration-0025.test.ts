import type { PGlite } from "@electric-sql/pglite"
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest"
import { createTestDb, runAs } from "./test-db"

const USER = "00000000-0000-4000-8000-000000000002"
const OTHER = "00000000-0000-4000-8000-000000000003"
const DEMO = "00000000-0000-4000-8000-000000000004"
const PACK = "00000000-0000-4000-8000-0000000000a1"
const DRAFT = "00000000-0000-4000-8000-0000000000a2"

let db: PGlite
const as = <T = Record<string, unknown>>(who: string, sql: string, params?: unknown[]) => runAs<T>(db, who, sql, params)
const server = <T = Record<string, unknown>>(sql: string, params?: unknown[]) => as<T>("service", sql, params)

const create = async (user: string, hash: string) =>
  (await server<{ id: string | null }>("select create_api_token($1, 'My laptop', $2, 'abcd') as id", [user, hash]))[0].id
const use = async (hash: string, perMinute = 60) =>
  (
    await server<{ r: { user_id: string; allowed: boolean; retry_after: number } | null }>("select use_api_token($1, $2) as r", [
      hash,
      perMinute,
    ])
  )[0].r
const search = async (user: string, query = "", limit = 20) =>
  (await server<{ title: string }>("select title from search_readable_prompts($1, $2, $3)", [user, query, limit])).map((r) => r.title)
const buy = (user: string, pack: string, edition: string) =>
  server("select fulfil_pack_purchase($1, $2, $3, 2900, 'usd', 's1', 'pi_1', true)", [user, pack, edition])
const subscribe = (status: string, accessFor: string) =>
  server(
    `select sync_subscription('sub_1', $1, 'cus_1', $2, 'month', now() + interval '20 days', null, true, now() + $3::interval, now())`,
    [USER, status, accessFor]
  )

beforeAll(async () => {
  db = await createTestDb()
  await db.query(
    `insert into auth.users (id, email, raw_app_meta_data) values ($1, 'b@example.com', '{}'), ($2, 'c@example.com', null),
      ($3, 'demo@example.com', '{"is_demo": true}')`,
    [USER, OTHER, DEMO]
  )
  await db.query(
    `insert into prompts (user_id, title, slug, prompt_text, description, is_archived, updated_at) values
      ($1, 'Reply to a review', 'a', 'Write to {{NAME}}', 'Polite', false, '2026-01-01'),
      ($1, 'Weekly plan', 'b', 'Mention the review', null, false, '2026-02-01'),
      ($1, 'Old review', 'c', 'x', null, true, '2026-03-01'),
      ($2, 'Private review', 'd', 'x', null, false, '2026-03-01')`,
    [USER, OTHER]
  )
  await db.query("insert into packs (id, slug, name, is_published) values ($1, 'one', 'Shop pack', true), ($2, 'draft', 'Draft', false)", [
    PACK,
    DRAFT,
  ])
  // Made-up prompts only: real pack text must never be in this repository.
  await db.query(
    `insert into pack_prompts (pack_id, title, prompt_text, section, is_free_sample) values
      ($1, 'pack core', 'x', 'core', false), ($1, 'pack free', 'x', 'core', true), ($1, 'pack kit', 'x', 'kit', false),
      ($2, 'draft core', 'x', 'core', false), ($2, 'draft free', 'x', 'core', true)`,
    [PACK, DRAFT]
  )
}, 60_000)

afterAll(() => db?.close())
beforeEach(() => db.exec("truncate api_tokens, api_rate_limits, entitlements, pack_purchases, subscriptions cascade"))

describe("tokens", () => {
  it("are listed only to their owner, without the hash", async () => {
    await create(USER, "h1")
    expect(await as(USER, "select name, hint from api_tokens")).toEqual([{ name: "My laptop", hint: "abcd" }])
    expect(await as(OTHER, "select id from api_tokens")).toEqual([])
    await expect(as(USER, "select token_hash from api_tokens")).rejects.toThrow(/permission denied/)
    await expect(as("anon", "select id from api_tokens")).rejects.toThrow(/permission denied/)
  })

  it("can't be made for the demo account, or past 10", async () => {
    await expect(create(DEMO, "d")).rejects.toThrow(/demo account/)
    for (let i = 0; i < 10; i++) expect(await create(USER, `h${i}`)).toBeTruthy()
    expect(await create(USER, "h10")).toBeNull()
    expect(await create(OTHER, "o1")).toBeTruthy()
  })

  it("stop working when they're revoked", async () => {
    const id = await create(USER, "h1")
    expect(await use("h1")).toMatchObject({ user_id: USER, allowed: true })
    expect(await as(USER, "select id from api_tokens where last_used_at is not null")).toHaveLength(1)
    await server("delete from api_tokens where id = $1", [id])
    expect(await use("h1")).toBeNull()
    expect(await use("never existed")).toBeNull()
  })

  it("share one limit per user, which starts again after a minute", async () => {
    await create(USER, "h1")
    await create(USER, "h2")
    await create(OTHER, "o1")
    expect((await use("h1", 2))?.allowed).toBe(true)
    expect((await use("h2", 2))?.allowed).toBe(true)
    const refused = await use("h1", 2)
    expect(refused?.allowed).toBe(false)
    expect(refused?.retry_after).toBeGreaterThan(0)
    expect(refused?.retry_after).toBeLessThanOrEqual(60)
    expect((await use("o1", 2))?.allowed).toBe(true)
    await db.exec("update api_rate_limits set window_start = now() - interval '61 seconds'")
    expect((await use("h1", 2))?.allowed).toBe(true)
  })
})

describe("what users and visitors can't do", () => {
  it.each([
    ["insert into api_tokens (user_id, name, token_hash, hint) values (auth.uid(), 'x', 'x', 'x')"],
    ["update api_tokens set name = 'x'"],
    ["delete from api_tokens"],
    ["select * from api_rate_limits"],
    ["delete from api_rate_limits"],
    ["select create_api_token(auth.uid(), 'x', 'x', 'x')"],
    ["select use_api_token('h1', 1000)"],
    [`select * from readable_prompts('${OTHER}')`],
    [`select * from search_readable_prompts('${OTHER}', '', 20)`],
    [`select user_can_read_pack_section('${OTHER}', '${PACK}', 'core')`],
  ])("%s", async (sql) => {
    for (const who of [USER, DEMO, "anon"]) await expect(as(who, sql)).rejects.toThrow(/permission denied/)
  })
})

describe("search", () => {
  it("finds own prompts with every word, title matches first, and nobody else's", async () => {
    expect(await search(USER, "review")).toEqual(["Reply to a review", "Weekly plan"])
    expect(await search(USER, "  REVIEW   polite ")).toEqual(["Reply to a review"])
    expect(await search(USER, "private")).toEqual([])
    expect(await search(USER, "100%_")).toEqual([])
  })

  it("lists the newest without a query, and keeps to the limit", async () => {
    expect(await search(USER, "", 1)).toHaveLength(1)
    expect((await search(USER)).sort()).toEqual(["Reply to a review", "Weekly plan", "pack free"])
  })

  it("finds pack prompts by the pack's name", async () => {
    expect(await search(USER, "shop")).toEqual(["pack free"])
  })
})

// The server reads without row-level security here, so it has to give exactly
// what the website's policies give.
describe("pack access matches the website", () => {
  it.each<[string, () => Promise<unknown>, string[]]>([
    ["nothing bought", async () => {}, ["pack free"]],
    ["core", () => buy(USER, PACK, "core"), ["pack core", "pack free"]],
    ["kit", () => buy(USER, PACK, "kit"), ["pack core", "pack free", "pack kit"]],
    ["Pro", () => subscribe("active", "20 days"), ["pack core", "pack free", "pack kit"]],
    ["expired Pro", () => subscribe("canceled", "0 seconds"), ["pack free"]],
    ["a bought draft", () => buy(USER, DRAFT, "core"), ["draft core", "draft free", "pack free"]],
  ])("%s", async (_name, setUp, expected) => {
    await setUp()
    const api = await server<{ title: string }>("select title from readable_prompts($1) where kind = 'pack' order by title", [USER])
    const site = await as<{ title: string }>(USER, "select title from pack_prompts order by title")
    expect(api.map((r) => r.title)).toEqual(expected)
    expect(site).toEqual(api)
  })

  it("gives the demo account free samples only", async () => {
    await buy(DEMO, PACK, "kit")
    expect(await search(DEMO, "pack")).toEqual(["pack free"])
  })
})
