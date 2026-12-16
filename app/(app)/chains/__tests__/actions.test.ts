import { beforeEach, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  user: { id: "u", email: "a@example.com", app_metadata: {} as Record<string, unknown> },
  getChain: vi.fn(),
  listChainTestCases: vi.fn(),
  startAiRun: vi.fn(),
  finishAiRun: vi.fn(),
  recordPromptUse: vi.fn(),
  generateText: vi.fn(),
  generateStructured: vi.fn(),
  insert: vi.fn(),
  rpc: vi.fn(),
}))

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("@/lib/dal", () => ({ requireSession: async () => mocks.user }))
vi.mock("@/lib/audit", () => ({ logAuditEvent: vi.fn() }))
vi.mock("@/lib/ai/usage", () => ({ logAiUsage: async () => 0.01 }))
vi.mock("@/lib/ai/limits", () => ({ startAiRun: mocks.startAiRun, finishAiRun: mocks.finishAiRun }))
vi.mock("@/lib/api/uses", () => ({ recordPromptUse: mocks.recordPromptUse }))
vi.mock("@/lib/queries/chains", () => ({ getChain: mocks.getChain, listChainTestCases: mocks.listChainTestCases }))
vi.mock("@/lib/ai", () => ({
  getAIProvider: (name: string, model: string) => ({
    name,
    model,
    generateText: mocks.generateText,
    generateStructured: mocks.generateStructured,
  }),
}))
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    rpc: mocks.rpc,
    from: (table: string) => ({
      insert: (row: unknown) => {
        mocks.insert(table, row)
        const done = { data: { id: "run", version_number: 1 }, error: null }
        return { select: () => ({ single: async () => done }), then: (ok: (v: unknown) => void) => ok(done) }
      },
    }),
  }),
}))

import { deleteChain, runChainTests, runPromptChain, saveChain, saveChainTestCase } from "../actions"

const ID = "00000000-0000-4000-8000-000000000001"
const MODEL = "claude-haiku-5-5"
const step = (n: number, promptText: string, inputVariable: string | null = null) => ({
  promptId: `p${n}`,
  promptVersionId: `v${n}`,
  versionNumber: n,
  title: `Prompt ${n}`,
  promptText,
  inputVariable,
})
const chain = { id: ID, name: "Chain", description: null, steps: [step(1, "Read {{NOTES}}"), step(2, "Use {{TEXT}}", "TEXT")] }
const usage = { provider: "anthropic", model: MODEL, inputTokens: 1, outputTokens: 1, latencyMs: 1 }
const testCase = { id: "c", name: "Case", inputValues: { NOTES: "n" }, inputText: "", expectedPoints: ["x"], bannedContent: [], formatRules: [] }
const input = { inputValues: { NOTES: "n" } }

beforeEach(() => {
  vi.clearAllMocks()
  mocks.user.app_metadata = {}
  mocks.getChain.mockResolvedValue(chain)
  mocks.listChainTestCases.mockResolvedValue([testCase])
  mocks.startAiRun.mockResolvedValue({ runId: "r" })
  mocks.generateText.mockResolvedValue({ text: "answer", stopReason: "complete", ...usage })
  mocks.generateStructured.mockResolvedValue({ data: { score: 9, reason: "ok" }, ...usage })
  mocks.rpc.mockResolvedValue({ data: ID, error: null })
})

it("refuses the demo account before doing anything", async () => {
  mocks.user.app_metadata = { is_demo: true }
  const results = await Promise.all([
    saveChain(null, {}),
    deleteChain(ID),
    runPromptChain(ID, MODEL, input),
    saveChainTestCase(ID, null, testCase),
    runChainTests(ID, MODEL),
  ])
  for (const result of results) expect(result.error).toMatch(/read-only in the demo/)
  expect(mocks.startAiRun).not.toHaveBeenCalled()
  expect(mocks.rpc).not.toHaveBeenCalled()
})

it("runs a chain as one AI run and counts a use of each prompt", async () => {
  const { result } = await runPromptChain(ID, MODEL, input)
  expect(result).toMatchObject({ note: null, outputs: [{ title: "Prompt 1" }, { title: "Prompt 2" }] })
  expect(mocks.startAiRun).toHaveBeenCalledTimes(1)
  expect(mocks.finishAiRun).toHaveBeenCalledWith("r", true)
  expect(mocks.recordPromptUse.mock.calls).toEqual([["u", "prompt:p1", "run"], ["u", "prompt:p2", "run"]])
})

it("shows what was done when a later step fails, and counts only the steps that answered", async () => {
  mocks.generateText.mockResolvedValueOnce({ text: "one", stopReason: "complete", ...usage }).mockRejectedValueOnce(new Error("down"))
  const { result } = await runPromptChain(ID, MODEL, input)
  expect(result?.outputs).toHaveLength(1)
  expect(result?.note).toMatch(/Step 2/)
  expect(mocks.recordPromptUse).toHaveBeenCalledTimes(1)

  mocks.generateText.mockRejectedValueOnce(new Error("down"))
  expect((await runPromptChain(ID, MODEL, input)).error).toMatch(/Step 1/)
  expect(mocks.finishAiRun).toHaveBeenLastCalledWith("r", false)
})

it("makes no AI call when the chain can't run or the limit is reached", async () => {
  expect((await runPromptChain(ID, MODEL, {})).error).toBe("Fill in NOTES first.")
  expect((await runPromptChain(ID, "gpt-unknown", input)).error).toBe("Choose a model.")
  expect((await runPromptChain("not-an-id", MODEL, input)).error).toBe("Chain not found.")
  mocks.listChainTestCases.mockResolvedValueOnce([{ ...testCase, inputValues: {} }])
  expect((await runChainTests(ID, MODEL)).error).toMatch(/"Case" has no value for NOTES/)
  mocks.listChainTestCases.mockResolvedValueOnce(Array(11).fill(testCase))
  expect((await runChainTests(ID, MODEL)).error).toMatch(/up to 10/)
  mocks.startAiRun.mockResolvedValue({ error: "Limit reached" })
  expect((await runPromptChain(ID, MODEL, input)).error).toBe("Limit reached")
  expect((await runChainTests(ID, MODEL)).error).toBe("Limit reached")
  mocks.getChain.mockResolvedValue({ ...chain, steps: [chain.steps[0], { ...chain.steps[1], promptId: null }] })
  expect((await runChainTests(ID, MODEL)).error).toMatch(/step 2 was deleted/)
  expect(mocks.generateText).not.toHaveBeenCalled()
  expect(mocks.insert).not.toHaveBeenCalled()
})

it("saves a test run with what was tested and every step's answer", async () => {
  expect(await runChainTests(ID, MODEL)).toEqual({ runId: "run" })
  const [[runTable, run], [resultTable, result]] = mocks.insert.mock.calls
  expect(runTable).toBe("prompt_chain_test_runs")
  expect(run.steps).toEqual([
    { promptId: "p1", promptVersionId: "v1", versionNumber: 1, inputVariable: null },
    { promptId: "p2", promptVersionId: "v2", versionNumber: 2, inputVariable: "TEXT" },
  ])
  expect(resultTable).toBe("prompt_chain_test_results")
  expect(result).toMatchObject({ run_id: "run", test_case_id: "c", score: 9 })
  expect(result.step_outputs).toHaveLength(2)
  // Tests aren't real use.
  expect(mocks.recordPromptUse).not.toHaveBeenCalled()
})

it("saves name, links and order together", async () => {
  const steps = [{ promptId: ID, inputVariable: "X" }, { promptId: ID, inputVariable: "TEXT" }]
  expect(await saveChain(null, { name: " Chain ", steps })).toEqual({ id: ID })
  expect(mocks.rpc).toHaveBeenCalledWith("save_prompt_chain", {
    p_chain_id: null,
    p_name: "Chain",
    p_description: null,
    p_steps: [{ prompt_id: ID, input_variable: null }, { prompt_id: ID, input_variable: "TEXT" }],
  })
  expect((await saveChain(null, { name: "", steps })).error).toBe("Give the chain a name")
})
