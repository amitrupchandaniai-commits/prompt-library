import type { PGlite } from "@electric-sql/pglite"
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest"
import { createTestDb, runAs } from "./test-db"

const USER = "00000000-0000-4000-8000-000000000002"
const DEMO = "00000000-0000-4000-8000-000000000004"
const PACK = "00000000-0000-4000-8000-0000000000a1"

type Scores = {
  test_score: number | null
  haiku_score: number | null
  sonnet_score: number | null
  test_runs: number | null
  example_output: string | null
  best_model: string | null
}

let db: PGlite
const scores = async (title: string) =>
  (
    await db.query<Scores>(
      "select test_score, haiku_score, sonnet_score, test_runs, example_output, best_model from pack_prompts where title = $1",
      [title]
    )
  ).rows[0]

beforeAll(async () => {
  db = await createTestDb()
  await db.query(
    `insert into auth.users (id, email, raw_app_meta_data) values ($1, 'b@example.com', '{}'), ($2, 'demo@example.com', '{"is_demo": true}')`,
    [USER, DEMO]
  )
  await db.query("insert into packs (id, slug, name, is_published) values ($1, 'one', 'One', true)", [PACK])
}, 60_000)
afterAll(() => db?.close())

beforeEach(async () => {
  await db.exec("truncate pack_prompts cascade")
  await db.query(
    `insert into pack_prompts (pack_id, title, prompt_text, example_input, is_free_sample, example_output, test_score, best_model, haiku_score, sonnet_score, test_runs)
     values ($1, 'locked', 'x', 'A = 1', false, 'locked answer', 7, 'm', 7, 4, 3), ($1, 'free', 'x', 'A = 1', true, 'free answer', 8, 'm', 6, 8, 3)`,
    [PACK]
  )
})

it("leaves the new columns empty on prompts tested before", async () => {
  await db.query("insert into pack_prompts (pack_id, title, prompt_text, test_score) values ($1, 'old', 'x', 9)", [PACK])
  expect(await scores("old")).toMatchObject({ test_score: 9, haiku_score: null, sonnet_score: null, test_runs: null })
})

it("lets the script save a score for each model and the number of runs", async () => {
  await runAs(db, "service", "update pack_prompts set haiku_score = 0, sonnet_score = 10, test_runs = 5, test_score = 10 where title = 'free'")
  expect(await scores("free")).toMatchObject({ haiku_score: 0, sonnet_score: 10, test_runs: 5, test_score: 10 })
  await runAs(db, "service", "update pack_prompts set haiku_score = null where title = 'free'")
  expect((await scores("free")).haiku_score).toBeNull()
})

it("only accepts model scores from 0 to 10 and at least 1 run", async () => {
  for (const bad of ["haiku_score = 11", "haiku_score = -1", "sonnet_score = 11", "sonnet_score = -1", "test_runs = 0"]) {
    await expect(runAs(db, "service", `update pack_prompts set ${bad}`), bad).rejects.toThrow(/check constraint/)
  }
})

it("lets no signed-in user or visitor change them", async () => {
  for (const who of [USER, DEMO, "anon"]) {
    await expect(runAs(db, who, "update pack_prompts set haiku_score = 10, sonnet_score = 10, test_runs = 9")).rejects.toThrow(
      /permission denied/
    )
  }
})

it("shows them only with a prompt the user can read", async () => {
  for (const who of [USER, DEMO]) {
    expect(await runAs(db, who, "select haiku_score, sonnet_score, test_runs from pack_prompts")).toEqual([
      { haiku_score: 6, sonnet_score: 8, test_runs: 3 },
    ])
  }
})

it("clears them with the rest of the result when the prompt or example input changes, and only then", async () => {
  await runAs(db, "service", "update pack_prompts set tip = 'new', prompt_text = 'x' where title = 'free'")
  expect(await scores("free")).toMatchObject({ haiku_score: 6, sonnet_score: 8, test_runs: 3, test_score: 8 })
  await runAs(db, "service", "update pack_prompts set prompt_text = 'y' where title = 'free'")
  await runAs(db, "service", "update pack_prompts set example_input = 'A = 2' where title = 'locked'")
  for (const title of ["free", "locked"]) {
    expect(await scores(title)).toEqual({
      test_score: null,
      haiku_score: null,
      sonnet_score: null,
      test_runs: null,
      example_output: null,
      best_model: null,
    })
  }
})
