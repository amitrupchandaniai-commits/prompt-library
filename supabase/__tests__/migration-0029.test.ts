import type { PGlite } from "@electric-sql/pglite"
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest"
import { createTestDb, runAs } from "./test-db"

const ADMIN = "00000000-0000-4000-8000-000000000001"
const USER = "00000000-0000-4000-8000-000000000002"
const DEMO = "00000000-0000-4000-8000-000000000004"
const PACK = "00000000-0000-4000-8000-0000000000a1"
const DRAFT = "00000000-0000-4000-8000-0000000000a2"
const EVERYTHING = ["draft core", "draft free", "draft kit", "pack core", "pack free", "pack kit"]

let db: PGlite
const as = <T = Record<string, unknown>>(who: string, sql: string, params?: unknown[]) => runAs<T>(db, who, sql, params)
const onSite = async (who: string) =>
  (await as<{ title: string }>(who, "select title from pack_prompts order by title")).map((r) => r.title)
const inTools = async (who: string) =>
  (
    await as<{ title: string }>("service", "select title from readable_prompts($1) where kind = 'pack' order by title", [who])
  ).map((r) => r.title)
const setAdmin = async (id: string, isAdmin: boolean) => {
  await db.exec("alter table profiles disable trigger user")
  await db.query("update profiles set is_admin = $2 where id = $1", [id, isAdmin])
  await db.exec("alter table profiles enable trigger user")
}

beforeAll(async () => {
  db = await createTestDb()
  await db.query(
    `insert into auth.users (id, email, raw_app_meta_data) values ($1, 'a@example.com', null), ($2, 'b@example.com', '{}'),
      ($3, 'demo@example.com', '{"is_demo": true}')`,
    [ADMIN, USER, DEMO]
  )
  await setAdmin(ADMIN, true)
  await db.query("insert into prompts (user_id, title, slug, prompt_text) values ($1, 'private', 'p', 'x')", [USER])
  await db.query("insert into packs (id, slug, name, is_published) values ($1, 'one', 'One', true), ($2, 'draft', 'Draft', false)", [
    PACK,
    DRAFT,
  ])
  // Made-up prompts only: real pack text must never be in this repository.
  await db.query(
    `insert into pack_prompts (pack_id, title, prompt_text, section, is_free_sample) values
      ($1, 'pack core', 'x', 'core', false), ($1, 'pack free', 'x', 'core', true), ($1, 'pack kit', 'x', 'kit', false),
      ($2, 'draft core', 'x', 'core', false), ($2, 'draft free', 'x', 'core', true), ($2, 'draft kit', 'x', 'kit', false)`,
    [PACK, DRAFT]
  )
}, 60_000)

afterAll(() => db?.close())
beforeEach(() => db.exec("truncate entitlements, pack_purchases, subscriptions cascade"))

describe("previewing packs", () => {
  it("shows the admin every pack prompt, drafts included, on the website and in connected tools", async () => {
    expect(await onSite(ADMIN)).toEqual(EVERYTHING)
    expect(await inTools(ADMIN)).toEqual(EVERYTHING)
  })

  it("changes nothing for other users, the demo account and visitors", async () => {
    for (const who of [USER, DEMO]) {
      expect(await onSite(who)).toEqual(["pack free"])
      expect(await inTools(who)).toEqual(["pack free"])
    }
    await expect(onSite("anon")).rejects.toThrow(/permission denied/)
    await as("service", "select fulfil_pack_purchase($1, $2, 'core', 2900, 'usd', 's1', 'pi_1', true)", [USER, PACK])
    expect(await onSite(USER)).toEqual(["pack core", "pack free"])
    expect(await inTools(USER)).toEqual(["pack core", "pack free"])
  })

  it("never opens packs to the demo account, even if it were made an admin", async () => {
    await setAdmin(DEMO, true)
    expect(await onSite(DEMO)).toEqual(["pack free"])
    expect(await inTools(DEMO)).toEqual(["pack free"])
    await setAdmin(DEMO, false)
  })

  it("stops when someone is no longer an admin", async () => {
    await setAdmin(ADMIN, false)
    expect(await onSite(ADMIN)).toEqual(["pack free"])
    expect(await inTools(ADMIN)).toEqual(["pack free"])
    await setAdmin(ADMIN, true)
  })

  it("is for reading packs only", async () => {
    for (const sql of ["update pack_prompts set title = 'x'", "delete from pack_prompts"]) {
      await expect(as(ADMIN, sql)).rejects.toThrow(/permission denied/)
    }
    await expect(as(ADMIN, "select * from readable_prompts(auth.uid())")).rejects.toThrow(/permission denied/)
    const own = await as("service", "select title from readable_prompts($1) where kind = 'prompt'", [ADMIN])
    expect(own).toEqual([])
  })
})
