"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"
import { requireSession } from "@/lib/dal"
import { createClient } from "@/lib/supabase/server"
import { logAuditEvent } from "@/lib/audit"
import { isDemoUser, DEMO_CHAINS_LOCKED_MESSAGE } from "@/lib/demo"
import { getAIProvider } from "@/lib/ai"
import { logAiUsage } from "@/lib/ai/usage"
import { finishAiRun, startAiRun } from "@/lib/ai/limits"
import { recordPromptUse } from "@/lib/api/uses"
import { chainProblem, chainSnapshot, missingChainValues } from "@/lib/chains/chain"
import { maxChainCostUsd, maxChainTestCostUsd } from "@/lib/chains/cost"
import { runChain, runChainTestCase, type StepOutput } from "@/lib/chains/run"
import { forEachLimited } from "@/lib/prompt-tests/run"
import { getChain, listChainTestCases } from "@/lib/queries/chains"
import { ChainInputSchema, ChainSchema } from "@/lib/validations/chains"
import { findTestModel, GRADER_MODEL, MAX_TEST_CASES, TestCaseSchema } from "@/lib/validations/prompt-tests"

// Actions return { error } rather than throwing: Next.js hides thrown messages
// in production, and these are messages the user needs to read.
type ActionResult = { error?: string }

// All at once: a case takes as long as its steps added together, and the page has 5 minutes.
const CONCURRENT_CASES = MAX_TEST_CASES
const isId = (id: string) => z.uuid().safeParse(id).success

export async function saveChain(chainId: string | null, input: unknown): Promise<ActionResult & { id?: string }> {
  const user = await requireSession()
  if (isDemoUser(user)) return { error: DEMO_CHAINS_LOCKED_MESSAGE }
  if (chainId !== null && !isId(chainId)) return { error: "Chain not found." }

  const parsed = ChainSchema.safeParse(input)
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the chain and try again." }

  const supabase = await createClient()
  const { data: id, error } = await supabase.rpc("save_prompt_chain", {
    p_chain_id: chainId,
    p_name: parsed.data.name,
    p_description: parsed.data.description || null,
    p_steps: parsed.data.steps.map((s) => ({ prompt_id: s.promptId, input_variable: s.inputVariable })),
  })
  if (error || !id) {
    console.error("saveChain failed", error)
    return { error: "Couldn't save the chain. Please try again." }
  }

  await logAuditEvent({
    userId: user.id,
    action: "prompt_chain.saved",
    objectType: "prompt_chain",
    objectId: id,
    newValue: { name: parsed.data.name, steps: parsed.data.steps.length },
  })
  revalidatePath("/chains", "layout")
  return { id }
}

export async function deleteChain(chainId: string): Promise<ActionResult> {
  const user = await requireSession()
  if (isDemoUser(user)) return { error: DEMO_CHAINS_LOCKED_MESSAGE }
  if (!isId(chainId)) return { error: "Chain not found." }

  const supabase = await createClient()
  const { data, error } = await supabase
    .from("prompt_chains")
    .delete()
    .eq("id", chainId)
    .eq("user_id", user.id)
    .select("id")
  if (error || !data?.length) return { error: "Couldn't delete the chain. Please try again." }

  await logAuditEvent({ userId: user.id, action: "prompt_chain.deleted", objectType: "prompt_chain", objectId: chainId })
  revalidatePath("/chains")
  return {}
}

export type ChainRunResult = {
  outputs: StepOutput[]
  /** Set when the chain stopped early or its last answer is incomplete. */
  note: string | null
  costUsd: number
  latencyMs: number
}

/** Runs the chain once on the given inputs. Nothing is saved, as in Prompt Tester. */
export async function runPromptChain(
  chainId: string,
  model: string,
  input: unknown
): Promise<{ result: ChainRunResult; error?: undefined } | { result?: undefined; error: string }> {
  const user = await requireSession()
  if (isDemoUser(user)) return { error: DEMO_CHAINS_LOCKED_MESSAGE }
  if (!isId(chainId)) return { error: "Chain not found." }

  const selected = findTestModel(model)
  if (!selected) return { error: "Choose a model." }
  const parsed = ChainInputSchema.safeParse(input)
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the inputs and try again." }

  const chain = await getChain(user.id, chainId)
  if (!chain) return { error: "Chain not found." }
  const problem = chainProblem(chain.steps)
  if (problem) return { error: problem }
  const missing = missingChainValues(chain.steps, parsed.data)
  if (missing.length > 0) return { error: `Fill in ${missing.join(", ")} first.` }

  const aiRun = await startAiRun(user, "prompt_chain", maxChainCostUsd(selected.model, chain.steps, parsed.data))
  if (aiRun.error !== undefined) return { error: aiRun.error }

  const outcome = await runChain({
    userId: user.id,
    steps: chain.steps,
    input: parsed.data,
    provider: getAIProvider(selected.provider, selected.model),
    feature: "prompt_chain",
    log: logAiUsage,
  })
  await finishAiRun(aiRun.runId, outcome.outputs.length > 0)

  // A prompt used twice in the chain was really used twice. Only steps that answered count.
  await Promise.all(
    chain.steps
      .slice(0, outcome.outputs.length)
      .map((step) => recordPromptUse(user.id, `prompt:${step.promptId}`, "run"))
  )

  if (outcome.outputs.length === 0) {
    return { error: outcome.error ?? "The model returned an empty answer. Please try again." }
  }
  return {
    result: {
      outputs: outcome.outputs,
      note: outcome.error ?? (outcome.emptyStep ? `Step ${outcome.emptyStep} returned an empty answer.` : null),
      costUsd: outcome.costUsd,
      latencyMs: outcome.latencyMs,
    },
  }
}

export async function saveChainTestCase(chainId: string, caseId: string | null, input: unknown): Promise<ActionResult> {
  const user = await requireSession()
  if (isDemoUser(user)) return { error: DEMO_CHAINS_LOCKED_MESSAGE }
  if (!isId(chainId)) return { error: "Chain not found." }

  const parsed = TestCaseSchema.safeParse(input)
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the test case and try again." }

  const supabase = await createClient()
  const row = {
    name: parsed.data.name,
    input_values: parsed.data.inputValues,
    input_text: parsed.data.inputText || null,
    expected_points: parsed.data.expectedPoints,
    banned_content: parsed.data.bannedContent,
    format_rules: parsed.data.formatRules,
  }

  if (caseId) {
    const { data, error } = await supabase
      .from("prompt_chain_test_cases")
      .update(row)
      .eq("id", caseId)
      .eq("chain_id", chainId)
      .eq("user_id", user.id)
      .select("id")
    if (error || !data?.length) return { error: "Couldn't save the test case. Please try again." }
  } else {
    const existing = await listChainTestCases(user.id, chainId)
    if (existing.length >= MAX_TEST_CASES) return { error: `A chain can have up to ${MAX_TEST_CASES} test cases.` }
    const { error } = await supabase
      .from("prompt_chain_test_cases")
      .insert({ ...row, chain_id: chainId, user_id: user.id })
    if (error) return { error: "Couldn't save the test case. Please try again." }
  }

  revalidatePath(`/chains/${chainId}`)
  return {}
}

export async function deleteChainTestCase(chainId: string, caseId: string): Promise<ActionResult> {
  const user = await requireSession()
  if (isDemoUser(user)) return { error: DEMO_CHAINS_LOCKED_MESSAGE }

  const supabase = await createClient()
  const { error } = await supabase
    .from("prompt_chain_test_cases")
    .delete()
    .eq("id", caseId)
    .eq("chain_id", chainId)
    .eq("user_id", user.id)
  if (error) return { error: "Couldn't delete the test case. Please try again." }

  revalidatePath(`/chains/${chainId}`)
  return {}
}

/** Runs every test case through the whole chain on one model and saves the scores. */
export async function runChainTests(chainId: string, model: string): Promise<ActionResult & { runId?: string }> {
  const user = await requireSession()
  if (isDemoUser(user)) return { error: DEMO_CHAINS_LOCKED_MESSAGE }
  if (!isId(chainId)) return { error: "Chain not found." }

  const selected = findTestModel(model)
  if (!selected) return { error: "Choose a model to test." }

  const [chain, cases] = await Promise.all([getChain(user.id, chainId), listChainTestCases(user.id, chainId)])
  if (!chain) return { error: "Chain not found." }
  const problem = chainProblem(chain.steps)
  if (problem) return { error: problem }
  if (cases.length === 0) return { error: "Add a test case first." }
  if (cases.length > MAX_TEST_CASES) return { error: `A run can have up to ${MAX_TEST_CASES} test cases.` }
  for (const testCase of cases) {
    const missing = missingChainValues(chain.steps, testCase)
    if (missing.length > 0) {
      return { error: `"${testCase.name}" has no value for ${missing.join(", ")}. Edit the test case and run again.` }
    }
  }

  const aiRun = await startAiRun(user, "prompt_chain_test", maxChainTestCostUsd(selected.model, chain.steps, cases))
  if (aiRun.error !== undefined) return { error: aiRun.error }

  const supabase = await createClient()
  const { data: run, error: runError } = await supabase
    .from("prompt_chain_test_runs")
    .insert({
      user_id: user.id,
      chain_id: chainId,
      steps: chainSnapshot(chain.steps),
      provider: selected.provider,
      model: selected.model,
      grader_model: GRADER_MODEL,
    })
    .select("id, version_number")
    .single()
  if (runError || !run) {
    await finishAiRun(aiRun.runId, false)
    return { error: "Couldn't start the run. Please try again." }
  }

  const provider = getAIProvider(selected.provider, selected.model)
  const grader = getAIProvider("anthropic", GRADER_MODEL)
  let unsaved = 0
  let gaveResult = false

  // Each result is saved as it finishes, so a timeout keeps what's done.
  await forEachLimited(cases, CONCURRENT_CASES, async ({ id, ...testCase }) => {
    const outcome = await runChainTestCase({
      userId: user.id,
      steps: chain.steps,
      testCase,
      provider,
      grader,
      log: logAiUsage,
    })
    if (outcome.outputs.length > 0) gaveResult = true
    const { error } = await supabase.from("prompt_chain_test_results").insert({
      run_id: run.id,
      test_case_id: id,
      case_snapshot: testCase,
      step_outputs: outcome.outputs,
      score: outcome.score,
      reason: outcome.reason,
      error: outcome.error,
      cost_usd: outcome.costUsd,
      latency_ms: outcome.latencyMs,
    })
    if (error) {
      console.error("runChainTests: saving a result failed", run.id, error)
      unsaved += 1
    }
  })
  await finishAiRun(aiRun.runId, gaveResult)

  await logAuditEvent({
    userId: user.id,
    action: "prompt_chain_tests.run",
    objectType: "prompt_chain",
    objectId: chainId,
    newValue: { version: run.version_number, model: selected.model, cases: cases.length },
  })

  revalidatePath(`/chains/${chainId}`)
  return unsaved > 0
    ? { runId: run.id, error: `${unsaved} of ${cases.length} results couldn't be saved.` }
    : { runId: run.id }
}

/** Every step's answer for one run, by result id. Loaded on demand because they can be long. */
export async function getChainRunOutputs(runId: string): Promise<Record<string, string>> {
  await requireSession()
  const supabase = await createClient()
  // Row-level security limits this to the user's own runs.
  const { data } = await supabase.from("prompt_chain_test_results").select("id, step_outputs").eq("run_id", runId)
  return Object.fromEntries(
    (data ?? []).map((row) => [
      row.id,
      (row.step_outputs as StepOutput[]).map((s, i) => `Step ${i + 1}: ${s.title}\n\n${s.output}`).join("\n\n———\n\n"),
    ])
  )
}
