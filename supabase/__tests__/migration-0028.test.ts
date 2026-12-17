import type { PGlite } from "@electric-sql/pglite"
import { afterAll, beforeAll, expect, it } from "vitest"
import { createTestDb, runAs } from "./test-db"

const AMIT = "00000000-0000-4000-8000-000000000001"
const OTHER = "00000000-0000-4000-8000-000000000002"
const DEMO = "00000000-0000-4000-8000-000000000003"

let db: PGlite
let prompts: Record<string, string>
let chain: string

const as = <T>(who: string, sql: string, params?: unknown[]) => runAs<T>(db, who, sql, params)

async function save(who: string, id: string | null, steps: { prompt_id: string; input_variable: string | null }[]) {
  const [row] = await as<{ id: string }>(who, "select save_prompt_chain($1, 'Chain', null, $2) as id", [id, JSON.stringify(steps)])
  return row.id
}
const step = (prompt: string, input_variable: string | null = null) => ({ prompt_id: prompts[prompt], input_variable })

const run = (who: string, chainId: string, steps: string) =>
  as<{ id: string; version_number: number }>(
    who,
    // The version number sent here must be ignored.
    `insert into prompt_chain_test_runs (user_id, chain_id, steps, version_number, provider, model, grader_model)
     values ($1, $2, $3, 99, 'anthropic', 'm', 'g') returning id, version_number`,
    [who, chainId, steps]
  )
const DENIED = /row-level security/
const NO_PRIVILEGE = /permission denied/

beforeAll(async () => {
  db = await createTestDb()
  await db.query(
    `insert into auth.users (id, email, raw_app_meta_data) values
      ($1, 'a@example.com', '{}'), ($2, 'b@example.com', null), ($3, 'demo@example.com', '{"is_demo": true}')`,
    [AMIT, OTHER, DEMO]
  )
  prompts = {}
  for (const [key, owner] of [["a", AMIT], ["b", AMIT], ["c", AMIT], ["other", OTHER], ["demo", DEMO]]) {
    const { rows } = await db.query<{ id: string }>(
      "insert into prompts (user_id, title, slug, prompt_text) values ($1, $2, $2, 'Hi') returning id",
      [owner, key]
    )
    prompts[key] = rows[0].id
  }
  chain = await save(AMIT, null, [step("a"), step("b", "TEXT")])
}, 60_000)
afterAll(() => db?.close())

const stepsOf = () =>
  as(AMIT, "select position, prompt_id, input_variable from prompt_chain_steps where chain_id = $1 order by position", [chain])

it("saves steps in order and replaces them all at once", async () => {
  await save(AMIT, chain, [step("b"), step("a"), step("c", "TEXT")])
  expect(await stepsOf()).toEqual([
    { position: 1, prompt_id: prompts.b, input_variable: null },
    { position: 2, prompt_id: prompts.a, input_variable: null },
    { position: 3, prompt_id: prompts.c, input_variable: "TEXT" },
  ])
  // A failed save leaves the old steps in place.
  await expect(save(AMIT, chain, [step("a"), step("other")])).rejects.toThrow(DENIED)
  await expect(save(AMIT, chain, [step("a", "TEXT"), step("b")])).rejects.toThrow(/check constraint/)
  await expect(save(AMIT, chain, [step("a")])).rejects.toThrow(/2 to 5 steps/)
  await expect(save(AMIT, chain, Array(6).fill(step("a")))).rejects.toThrow(/2 to 5 steps/)
  expect(await stepsOf()).toHaveLength(3)
})

it("keeps chains private and refuses the demo account", async () => {
  for (const table of ["prompt_chains", "prompt_chain_steps"]) {
    expect(await as(OTHER, `select id from ${table}`)).toEqual([])
    await expect(as("anon", `select id from ${table}`)).rejects.toThrow(NO_PRIVILEGE)
  }
  await expect(save(OTHER, chain, [step("other"), step("other")])).rejects.toThrow(/Chain not found/)
  await expect(save(DEMO, null, [step("demo"), step("demo")])).rejects.toThrow(DENIED)
  expect(await as(OTHER, "delete from prompt_chains where id = $1 returning id", [chain])).toEqual([])

  // Even a chain the demo account somehow owned would be read-only.
  const { rows } = await db.query<{ id: string }>("insert into prompt_chains (user_id, name) values ($1, 'D') returning id", [DEMO])
  const demoChain = rows[0].id
  expect(await as(DEMO, "select id from prompt_chains")).toEqual([{ id: demoChain }])
  await expect(save(DEMO, demoChain, [step("demo"), step("demo")])).rejects.toThrow(/Chain not found/)
  expect(await as(DEMO, "delete from prompt_chains returning id")).toEqual([])
  await expect(run(DEMO, demoChain, "[]")).rejects.toThrow(DENIED)
  await expect(
    as(DEMO, "insert into prompt_chain_steps (chain_id, position, prompt_id) values ($1, 1, $2)", [demoChain, prompts.demo])
  ).rejects.toThrow(DENIED)
  await expect(
    as(DEMO, "insert into prompt_chain_test_cases (user_id, chain_id, name) values ($1, $2, 'x')", [DEMO, demoChain])
  ).rejects.toThrow(DENIED)
})

it("numbers versions by what was tested, whatever the caller sends", async () => {
  const numbers = []
  for (const steps of ['[{"a": 1, "b": 2}]', '[{"b": 2, "a": 1}]', '[{"a": 2, "b": 2}]', '[{"a": 2, "b": 2}]', '[{"a": 1, "b": 2}]']) {
    numbers.push((await run(AMIT, chain, steps))[0].version_number)
  }
  expect(numbers).toEqual([1, 1, 2, 2, 3])
  await expect(run(OTHER, chain, "[]")).rejects.toThrow(DENIED)
})

it("keeps scores as append-only history", async () => {
  const CASE = "insert into prompt_chain_test_cases (user_id, chain_id, name) values ($1, $2, 'Case') returning id"
  const RESULT = "insert into prompt_chain_test_results (run_id, test_case_id, case_snapshot, score) values ($1, $2, '{}', $3) returning id"
  const [testCase] = await as<{ id: string }>(AMIT, CASE, [AMIT, chain])
  const [{ id: runId }] = await run(AMIT, chain, "[]")
  await as(AMIT, RESULT, [runId, testCase.id, 8])
  await expect(as(AMIT, RESULT, [runId, testCase.id, 11])).rejects.toThrow(/check constraint/)
  await expect(as(OTHER, RESULT, [runId, null, 8])).rejects.toThrow(DENIED)
  await expect(as(OTHER, CASE, [OTHER, chain])).rejects.toThrow(DENIED)
  const otherChain = await save(AMIT, null, [step("a"), step("b")])
  const [otherCase] = await as<{ id: string }>(AMIT, CASE, [AMIT, otherChain])
  await expect(as(AMIT, RESULT, [runId, otherCase.id, 8])).rejects.toThrow(DENIED)

  for (const sql of ["update prompt_chain_test_results set score = 10", "delete from prompt_chain_test_results", "delete from prompt_chain_test_runs"]) {
    await expect(as(AMIT, sql)).rejects.toThrow(NO_PRIVILEGE)
  }
  expect(await as(OTHER, "select id from prompt_chain_test_results")).toEqual([])

  await as(AMIT, "delete from prompt_chain_test_cases where id = $1", [testCase.id])
  expect(await as(AMIT, "select test_case_id, score from prompt_chain_test_results")).toEqual([{ test_case_id: null, score: 8 }])
})

it("leaves a gap when a prompt in the chain is deleted, and cleans up with the chain", async () => {
  await as(AMIT, "delete from prompts where id = $1", [prompts.a])
  expect(await stepsOf()).toMatchObject([{ prompt_id: prompts.b }, { prompt_id: null }, { prompt_id: prompts.c }])

  await as(AMIT, "delete from prompt_chains where id = $1", [chain])
  expect(await as(AMIT, "select id from prompt_chain_test_results")).toEqual([])
})
