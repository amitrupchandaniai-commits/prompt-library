import type { PGlite } from "@electric-sql/pglite"
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest"
import { createTestDb, runAs } from "./test-db"

const ADMIN = "00000000-0000-4000-8000-000000000001"
const USER = "00000000-0000-4000-8000-000000000002"
const OTHER = "00000000-0000-4000-8000-000000000003"
const DEMO = "00000000-0000-4000-8000-000000000004"
const PROMPT = "00000000-0000-4000-8000-0000000000b1"
const DEMO_PROMPT = "00000000-0000-4000-8000-0000000000b2"
const PACK = "00000000-0000-4000-8000-0000000000a1"
const FREE = "00000000-0000-4000-8000-0000000000c1"
const LOCKED = "00000000-0000-4000-8000-0000000000c2"

let db: PGlite
const as = <T = Record<string, unknown>>(who: string, sql: string, params?: unknown[]) => runAs<T>(db, who, sql, params)
const server = <T = Record<string, unknown>>(sql: string, params?: unknown[]) => as<T>("service", sql, params)

const use = async (user: string, kind: string, id: string, action = "copy") =>
  (await server<{ r: boolean }>("select record_prompt_use($1, $2, $3, $4) as r", [user, kind, id, action]))[0].r
const vote = async (user: string, kind: string, id: string, isUp: boolean) =>
  (await server<{ r: string | null }>("select vote_on_prompt($1, $2, $3, $4) as r", [user, kind, id, isUp]))[0].r
type Totals = { uses: number; thumbs_up: number; thumbs_down: number }
const own = async (who: string) =>
  (await as<Totals>(who, "select uses, thumbs_up, thumbs_down from prompt_feedback()")).map((r) => [
    Number(r.uses),
    Number(r.thumbs_up),
    Number(r.thumbs_down),
  ])
const pack = async (who: string, id: string) =>
  (
    await as<Totals>(who, "select uses, thumbs_up, thumbs_down from pack_prompt_feedback($1) where pack_prompt_id = $2", [PACK, id])
  ).map((r) => [Number(r.uses), Number(r.thumbs_up), Number(r.thumbs_down)])

beforeAll(async () => {
  db = await createTestDb()
  await db.query(
    `insert into auth.users (id, email, raw_app_meta_data) values ($1, 'a@example.com', '{}'), ($2, 'b@example.com', '{}'),
      ($3, 'c@example.com', null), ($4, 'demo@example.com', '{"is_demo": true}')`,
    [ADMIN, USER, OTHER, DEMO]
  )
  await db.exec("alter table profiles disable trigger user")
  await db.query("update profiles set is_admin = true where id = $1", [ADMIN])
  await db.exec("alter table profiles enable trigger user")
  await db.query(
    "insert into prompts (id, user_id, title, slug, prompt_text) values ($1, $2, 't', 'a', 'x'), ($3, $4, 't', 'b', 'x')",
    [PROMPT, USER, DEMO_PROMPT, DEMO]
  )
  await db.query("insert into packs (id, slug, name, is_published) values ($1, 'one', 'One', true)", [PACK])
  // Made-up prompts only: real pack text must never be in this repository.
  await db.query(
    `insert into pack_prompts (id, pack_id, title, prompt_text, section, is_free_sample) values
      ($1, $3, 'free', 'x', 'core', true), ($2, $3, 'locked', 'x', 'core', false)`,
    [FREE, LOCKED, PACK]
  )
}, 60_000)

afterAll(() => db?.close())
beforeEach(() => db.exec("truncate prompt_uses, prompt_votes"))

describe("uses", () => {
  it("counts a repeat within a minute once, but every run and every kind of use", async () => {
    expect(await use(USER, "prompt", PROMPT)).toBe(true)
    expect(await use(USER, "prompt", PROMPT)).toBe(false)
    expect(await use(USER, "prompt", PROMPT, "mcp")).toBe(true)
    expect(await use(USER, "prompt", PROMPT, "run")).toBe(true)
    expect(await use(USER, "prompt", PROMPT, "run")).toBe(true)
    await db.exec("update prompt_uses set created_at = now() - interval '2 minutes'")
    expect(await use(USER, "prompt", PROMPT)).toBe(true)
    expect(await own(USER)).toEqual([[5, 0, 0]])
  })

  it("ignores prompts the user can't read, and the demo account", async () => {
    expect(await use(OTHER, "prompt", PROMPT)).toBe(false)
    expect(await use(USER, "pack", LOCKED)).toBe(false)
    expect(await use(USER, "nonsense", PROMPT)).toBe(false)
    expect(await use(DEMO, "prompt", DEMO_PROMPT)).toBe(false)
    expect(await use(DEMO, "pack", FREE)).toBe(false)
    expect((await db.query("select 1 from prompt_uses")).rows).toHaveLength(0)
  })

  it("doesn't change when the prompt was last edited", async () => {
    const edited = async () => (await db.query("select updated_at from prompts where id = $1", [PROMPT])).rows[0]
    const before = await edited()
    await use(USER, "prompt", PROMPT)
    await vote(USER, "prompt", PROMPT, true)
    expect(await edited()).toEqual(before)
  })
})

describe("votes", () => {
  it("add up on your own prompt, and start again when its text changes", async () => {
    for (const isUp of [false, false, true, false]) expect(await vote(USER, "prompt", PROMPT, isUp)).toBeTruthy()
    expect(await own(USER)).toEqual([[0, 1, 3]])
    await as(USER, "update prompts set title = 'new title' where id = $1", [PROMPT])
    expect(await own(USER)).toEqual([[0, 1, 3]])
    await as(USER, "update prompts set prompt_text = prompt_text || ' better' where id = $1", [PROMPT])
    expect(await own(USER)).toEqual([])
  })

  it("count once per person on a pack prompt, and can be changed or taken back", async () => {
    await vote(USER, "pack", FREE, false)
    await vote(OTHER, "pack", FREE, false)
    expect(await pack(ADMIN, FREE)).toEqual([[0, 0, 2]])
    expect(await vote(USER, "pack", FREE, true)).toBeTruthy()
    expect(await pack(ADMIN, FREE)).toEqual([[0, 1, 1]])
    expect(await vote(USER, "pack", FREE, true)).toBeNull()
    expect(await pack(ADMIN, FREE)).toEqual([[0, 0, 1]])
  })

  it("start again when a pack prompt's text changes, and the same person can vote again", async () => {
    await vote(USER, "pack", FREE, false)
    await db.query("update pack_prompts set prompt_text = prompt_text || ' better' where id = $1", [FREE])
    expect(await pack(ADMIN, FREE)).toEqual([[0, 0, 0]])
    expect(await vote(USER, "pack", FREE, false)).toBeTruthy()
    expect(await pack(ADMIN, FREE)).toEqual([[0, 0, 1]])
  })

  it("are refused on prompts the user can't read, and for the demo account", async () => {
    await expect(vote(OTHER, "prompt", PROMPT, true)).rejects.toThrow(/cannot vote/)
    await expect(vote(USER, "pack", LOCKED, true)).rejects.toThrow(/cannot vote/)
    await expect(vote(DEMO, "prompt", DEMO_PROMPT, true)).rejects.toThrow(/cannot vote/)
    await expect(vote(DEMO, "pack", FREE, true)).rejects.toThrow(/cannot vote/)
  })
})

describe("who sees and writes what", () => {
  it("shows users only their own rows, and pack totals only to the admin", async () => {
    await use(USER, "pack", FREE)
    await vote(USER, "pack", FREE, false)
    expect(await as(USER, "select id from prompt_votes")).toHaveLength(1)
    expect(await as(OTHER, "select id from prompt_votes")).toHaveLength(0)
    expect(await as(OTHER, "select id from prompt_uses")).toHaveLength(0)
    expect(await pack(USER, FREE)).toEqual([])
    expect(await pack(ADMIN, FREE)).toEqual([[1, 0, 1]])
  })

  it.each([
    ["insert into prompt_uses (user_id, prompt_id, action) select auth.uid(), id, 'copy' from prompts"],
    ["insert into prompt_votes (user_id, prompt_id, is_up) select auth.uid(), id, true from prompts"],
    ["update prompt_votes set is_up = true"],
    ["delete from prompt_votes"],
    ["delete from prompt_uses"],
    [`select record_prompt_use(auth.uid(), 'prompt', '${PROMPT}', 'copy')`],
    [`select vote_on_prompt(auth.uid(), 'prompt', '${PROMPT}', true)`],
    [`select user_can_rate_prompt('${OTHER}', 'pack', '${FREE}')`],
  ])("refuses: %s", async (sql) => {
    for (const who of [USER, DEMO, "anon"]) await expect(as(who, sql)).rejects.toThrow(/permission denied/)
  })
})
