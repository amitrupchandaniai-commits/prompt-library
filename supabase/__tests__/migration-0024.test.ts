import { afterAll, beforeAll, expect, it } from "vitest"
import type { PGlite } from "@electric-sql/pglite"
import { applyMigrations, createTestDb, runAs } from "./test-db"

const USER = "00000000-0000-4000-8000-000000000002"
const DEMO = "00000000-0000-4000-8000-000000000004"
const PROMPT = "00000000-0000-4000-8000-0000000000b1"

let db: PGlite

// The state just before this migration, with the history it has to link.
beforeAll(async () => {
  db = await createTestDb("0024")
  await db.query(
    `insert into auth.users (id, email, raw_app_meta_data) values ($1, 'b@example.com', '{}'), ($2, 'demo@example.com', '{"is_demo": true}')`,
    [USER, DEMO]
  )
  for (const [prompt, at] of [["b1", "10:00"], ["b2", "11:00"], ["b3", "11:01"]]) {
    const id = `00000000-0000-4000-8000-0000000000${prompt}`
    await db.query("insert into prompts (id, user_id, title, slug, prompt_text) values ($1, $2, 't', $3, 'x')", [id, USER, prompt])
    await db.query(
      `with v as (insert into prompt_versions (prompt_id, version_number, title, prompt_text, created_by)
         values ($1, 99, 't', 'x', $2) returning id)
       insert into prompt_test_runs (user_id, prompt_id, prompt_version_id, version_number, provider, model, grader_model, created_at)
       select $2, $1, v.id, 99, 'anthropic', 'm', 'g', ('2026-12-01 ' || $3)::timestamptz from v`,
      [id, USER, at]
    )
  }
  await db.query(
    `insert into ai_usage_log (user_id, feature, provider, model, error, created_at) values
      ($1, 'prompt_test', 'anthropic', 'm', 'one run', '2026-12-01 10:01'),
      ($1, 'prompt_test', 'anthropic', 'm', 'two runs', '2026-12-01 11:02'),
      ($1, 'prompt_test', 'anthropic', 'm', 'too late', '2026-12-01 10:30'),
      ($1, 'prompt_tester', 'anthropic', 'm', 'tester', '2026-12-01 10:01')`,
    [USER]
  )
  await applyMigrations(db, (file) => file >= "0024")
}, 60_000)
afterAll(() => db?.close())

it("links past test answers to their prompt only when there's no doubt", async () => {
  const { rows } = await db.query("select error, prompt_id from ai_usage_log where prompt_id is not null")
  expect(rows).toEqual([{ error: "one run", prompt_id: PROMPT }])
})

it("keeps a cost when its prompt is deleted", async () => {
  await runAs(db, USER, "delete from prompts where id = $1", [PROMPT])
  const { rows } = await db.query("select prompt_id from ai_usage_log where error = 'one run'")
  expect(rows).toEqual([{ prompt_id: null }])
})

it("still lets no signed-in user write usage", async () => {
  for (const who of [USER, DEMO]) {
    await expect(
      runAs(db, who, "insert into ai_usage_log (user_id, feature, provider, model) values ($1, 'x', 'anthropic', 'm')", [who])
    ).rejects.toThrow(/permission denied|row-level security/)
  }
})
