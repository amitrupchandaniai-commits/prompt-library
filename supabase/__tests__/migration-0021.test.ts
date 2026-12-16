import type { PGlite } from "@electric-sql/pglite"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { createTestDb, runAs } from "./test-db"

// Acts as different signed-in users to check the access rules.

const AMIT = "00000000-0000-4000-8000-000000000001"
const OTHER = "00000000-0000-4000-8000-000000000002"
const DEMO = "00000000-0000-4000-8000-000000000003"

let db: PGlite

const as = <T>(userId: string, sql: string, params?: unknown[]) => runAs<T>(db, userId, sql, params)

async function createPrompt(userId: string, slug: string) {
  const [prompt] = await as<{ id: string }>(
    userId,
    "insert into prompts (user_id, title, slug, prompt_text) values ($1, $2, $2, 'Hi') returning id",
    [userId, slug]
  )
  const [version] = await as<{ id: string }>(
    userId,
    "insert into prompt_versions (prompt_id, version_number, title, prompt_text, created_by) values ($1, 1, 'T', 'Hi', $2) returning id",
    [prompt.id, userId]
  )
  return { promptId: prompt.id, versionId: version.id }
}

const INSERT_CASE =
  "insert into prompt_test_cases (user_id, prompt_id, name, expected_points) values ($1, $2, 'Case', '{a}') returning id"
const INSERT_RUN =
  "insert into prompt_test_runs (user_id, prompt_id, prompt_version_id, version_number, provider, model, grader_model) values ($1, $2, $3, 1, 'anthropic', 'm', 'g') returning id"
const INSERT_RESULT =
  "insert into prompt_test_results (run_id, test_case_id, case_snapshot, score) values ($1, $2, '{}', $3) returning id"

const DENIED = /row-level security/
const NO_PRIVILEGE = /permission denied/

describe("migration 0021", () => {
  let amit: { promptId: string; versionId: string }
  let other: { promptId: string; versionId: string }
  let demo: { promptId: string; versionId: string }
  let caseId: string
  let runId: string

  beforeAll(async () => {
    db = await createTestDb()
    await db.query(
      `insert into auth.users (id, email, raw_app_meta_data) values
        ($1, 'a@example.com', '{}'), ($2, 'b@example.com', null), ($3, 'demo@example.com', '{"is_demo": true}')`,
      [AMIT, OTHER, DEMO]
    )
    amit = await createPrompt(AMIT, "amit")
    other = await createPrompt(OTHER, "other")
    demo = await createPrompt(DEMO, "demo")
    caseId = (await as<{ id: string }>(AMIT, INSERT_CASE, [AMIT, amit.promptId]))[0].id
    runId = (await as<{ id: string }>(AMIT, INSERT_RUN, [AMIT, amit.promptId, amit.versionId]))[0].id
    await as(AMIT, INSERT_RESULT, [runId, caseId, 8])
  }, 60_000)

  afterAll(() => db?.close())

  it("lets the owner read and edit their own test cases", async () => {
    expect(await as(AMIT, "select id from prompt_test_cases")).toHaveLength(1)
    expect(await as(AMIT, "update prompt_test_cases set name = 'New' returning id")).toHaveLength(1)
  })

  it.each(["prompt_test_cases", "prompt_test_runs", "prompt_test_results"])("hides %s from other users", async (table) => {
    expect(await as(AMIT, `select id from ${table}`)).toHaveLength(1)
    expect(await as(OTHER, `select id from ${table}`)).toHaveLength(0)
  })

  it("stops users writing to someone else's prompt, run or test case", async () => {
    await expect(as(OTHER, INSERT_CASE, [AMIT, amit.promptId])).rejects.toThrow(DENIED)
    await expect(as(OTHER, INSERT_CASE, [OTHER, amit.promptId])).rejects.toThrow(DENIED)
    await expect(as(OTHER, INSERT_RUN, [OTHER, amit.promptId, amit.versionId])).rejects.toThrow(DENIED)
    await expect(as(OTHER, INSERT_RESULT, [runId, null, 10])).rejects.toThrow(DENIED)
    expect(await as(OTHER, "update prompt_test_cases set name = 'x' returning id")).toHaveLength(0)
    expect(await as(OTHER, "delete from prompt_test_cases returning id")).toHaveLength(0)
  })

  it("rejects a run filed under another prompt's version", async () => {
    await expect(as(AMIT, INSERT_RUN, [AMIT, amit.promptId, other.versionId])).rejects.toThrow(DENIED)
  })

  it("keeps runs and results append-only", async () => {
    await expect(as(AMIT, "update prompt_test_results set score = 10")).rejects.toThrow(NO_PRIVILEGE)
    await expect(as(AMIT, "delete from prompt_test_runs")).rejects.toThrow(NO_PRIVILEGE)
  })

  it("rejects scores outside 0-10", async () => {
    await expect(as(AMIT, INSERT_RESULT, [runId, caseId, 11])).rejects.toThrow(/score_check/)
  })

  it("blocks the demo account from writing to all three test tables", async () => {
    await expect(as(DEMO, INSERT_CASE, [DEMO, demo.promptId])).rejects.toThrow(DENIED)
    await expect(as(DEMO, INSERT_RUN, [DEMO, demo.promptId, demo.versionId])).rejects.toThrow(DENIED)

    // Rows seeded by the service role: visible to the demo user, but not changeable.
    const seededCase = (await db.query<{ id: string }>(INSERT_CASE, [DEMO, demo.promptId])).rows[0].id
    const seededRun = (await db.query<{ id: string }>(INSERT_RUN, [DEMO, demo.promptId, demo.versionId])).rows[0].id
    await expect(as(DEMO, INSERT_RESULT, [seededRun, seededCase, 10])).rejects.toThrow(DENIED)
    expect(await as(DEMO, "select id from prompt_test_cases")).toHaveLength(1)
    expect(await as(DEMO, "update prompt_test_cases set name = 'x' returning id")).toHaveLength(0)
    expect(await as(DEMO, "delete from prompt_test_cases returning id")).toHaveLength(0)
  })

  it("still lets the demo account save a framework on its prompts", async () => {
    const rows = await as(
      DEMO,
      `update prompts set framework = 'rtf', framework_parts = '{"task": "x"}' where id = $1 returning id`,
      [demo.promptId]
    )
    expect(rows).toHaveLength(1)
  })

  it("rejects an unknown framework", async () => {
    await expect(as(AMIT, "update prompts set framework = 'nope'")).rejects.toThrow(/framework_check/)
  })

  it("keeps past scores when a test case is deleted, and removes everything with the prompt", async () => {
    await as(AMIT, "delete from prompt_test_cases where id = $1", [caseId])
    expect(await as(AMIT, "select score, test_case_id from prompt_test_results")).toEqual([
      { score: 8, test_case_id: null },
    ])
    await as(AMIT, "delete from prompts where id = $1", [amit.promptId])
    expect(await as(AMIT, "select id from prompt_test_runs")).toHaveLength(0)
  })
})
