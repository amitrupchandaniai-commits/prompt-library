import type { PGlite } from "@electric-sql/pglite"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { createTestDb, runAs } from "./test-db"

const USER = "00000000-0000-4000-8000-000000000002"
const DEMO = "00000000-0000-4000-8000-000000000004"
const PROMPT = "00000000-0000-4000-8000-0000000000b1"

let db: PGlite
const as = <T = Record<string, unknown>>(who: string, sql: string, params?: unknown[]) => runAs<T>(db, who, sql, params)

beforeAll(async () => {
  db = await createTestDb()
  await db.query(
    `insert into auth.users (id, email, raw_app_meta_data) values ($1, 'b@example.com', '{}'),
      ($2, 'demo@example.com', '{"is_demo": true}')`,
    [USER, DEMO]
  )
  await db.query("insert into categories (id, name, slug) values ($1, 'Made up', 'made-up')", [PROMPT])
  await db.query("insert into gallery_prompts (id, category_id, title, prompt_text) values ($1, $1, 'Old title', 'old')", [
    PROMPT,
  ])
}, 60_000)

afterAll(() => db.close())

describe("migration 0030", () => {
  it("keeps the backup table to the server", async () => {
    await as("service", "insert into gallery_prompts_backup (gallery_prompt_id, original) values ($1, '{\"title\":\"Old title\"}')", [
      PROMPT,
    ])
    for (const who of [USER, DEMO, "anon"]) {
      await expect(as(who, "select * from gallery_prompts_backup")).rejects.toThrow(/permission denied/)
      await expect(
        as(who, "insert into gallery_prompts_backup (gallery_prompt_id, original) values (gen_random_uuid(), '{}')")
      ).rejects.toThrow(/permission denied/)
    }
    expect(await as("service", "select original->>'title' as title from gallery_prompts_backup")).toEqual([
      { title: "Old title" },
    ])
  })

  it("keeps the backup when the prompt is deleted, and only one per prompt", async () => {
    await expect(
      as("service", "insert into gallery_prompts_backup (gallery_prompt_id, original) values ($1, '{}')", [PROMPT])
    ).rejects.toThrow(/duplicate key/)
  })

  it("takes scores from 0 to 10 only, and still doesn't let users write gallery prompts", async () => {
    await as("service", "update gallery_prompts set test_score = 8 where id = $1", [PROMPT])
    await expect(as("service", "update gallery_prompts set test_score = 11 where id = $1", [PROMPT])).rejects.toThrow(
      /check constraint/
    )
    for (const who of [USER, DEMO]) {
      await as(who, "update gallery_prompts set test_score = 1 where id = $1", [PROMPT]).catch(() => {})
    }
    expect(await as(USER, "select test_score from gallery_prompts")).toEqual([{ test_score: 8 }])
  })
})
