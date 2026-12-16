import type { PGlite } from "@electric-sql/pglite"
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest"
import { createTestDb, runAs } from "./test-db"

const USER = "00000000-0000-4000-8000-000000000002"
const DEMO = "00000000-0000-4000-8000-000000000004"
const PACK = "00000000-0000-4000-8000-0000000000a1"

let db: PGlite
const result = async (title: string) =>
  (
    await db.query<{ example_output: string | null; test_score: number | null; best_model: string | null }>(
      "select example_output, test_score, best_model from pack_prompts where title = $1",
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
    `insert into pack_prompts (pack_id, title, prompt_text, example_input, is_free_sample, example_output, test_score, best_model)
     values ($1, 'locked', 'x', 'A = 1', false, 'locked answer', 9, 'm'), ($1, 'free', 'x', 'A = 1', true, 'free answer', 8, 'm')`,
    [PACK]
  )
})

it("shows an example answer only with a prompt the user can read", async () => {
  for (const who of [USER, DEMO]) {
    expect(await runAs(db, who, "select example_output from pack_prompts")).toEqual([{ example_output: "free answer" }])
  }
})

it("lets no signed-in user change a score", async () => {
  for (const who of [USER, DEMO]) {
    await expect(runAs(db, who, "update pack_prompts set test_score = 10")).rejects.toThrow(/permission denied/)
  }
})

it("only accepts scores from 0 to 10", async () => {
  await expect(runAs(db, "service", "update pack_prompts set test_score = 11")).rejects.toThrow(/check constraint/)
})

it("clears the result when the prompt or example input changes, and only then", async () => {
  await runAs(db, "service", "update pack_prompts set tip = 'new', prompt_text = 'x' where title = 'free'")
  expect((await result("free")).test_score).toBe(8)
  await runAs(db, "service", "update pack_prompts set prompt_text = 'y' where title = 'free'")
  await runAs(db, "service", "update pack_prompts set example_input = 'A = 2' where title = 'locked'")
  for (const title of ["free", "locked"]) {
    expect(await result(title)).toEqual({ example_output: null, test_score: null, best_model: null })
  }
})
