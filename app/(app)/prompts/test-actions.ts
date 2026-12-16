"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"
import { requireSession } from "@/lib/dal"
import { createClient } from "@/lib/supabase/server"
import { logAuditEvent } from "@/lib/audit"
import { isDemoUser, DEMO_TESTS_LOCKED_MESSAGE } from "@/lib/demo"
import { getAIProvider } from "@/lib/ai"
import { logAiUsage } from "@/lib/ai/usage"
import { remainingDailyAiBudgetUsd, DAILY_CAP_MESSAGE } from "@/lib/ai/rate-limit"
import { maxRunCostUsd } from "@/lib/prompt-tests/cost"
import { missingVariables } from "@/lib/prompt-tests/prompts"
import { forEachLimited, runTestCase } from "@/lib/prompt-tests/run"
import { listTestCases } from "@/lib/queries/prompt-tests"
import { findTestModel, GRADER_MODEL, MAX_TEST_CASES, TestCaseSchema } from "@/lib/validations/prompt-tests"

// Actions return { error } rather than throwing: Next.js hides thrown messages
// in production, and these are messages the user needs to read.
type ActionResult = { error?: string }

const CONCURRENT_CASES = 5
const IdSchema = z.uuid()

export async function saveTestCase(promptId: string, caseId: string | null, input: unknown): Promise<ActionResult> {
  const user = await requireSession()
  if (isDemoUser(user)) return { error: DEMO_TESTS_LOCKED_MESSAGE }
  if (!IdSchema.safeParse(promptId).success) return { error: "Prompt not found." }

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
      .from("prompt_test_cases")
      .update(row)
      .eq("id", caseId)
      .eq("prompt_id", promptId)
      .eq("user_id", user.id)
      .select("id")
    if (error || !data?.length) return { error: "Couldn't save the test case. Please try again." }
  } else {
    const existing = await listTestCases(user.id, promptId)
    if (existing.length >= MAX_TEST_CASES) {
      return { error: `A prompt can have up to ${MAX_TEST_CASES} test cases.` }
    }
    const { error } = await supabase
      .from("prompt_test_cases")
      .insert({ ...row, prompt_id: promptId, user_id: user.id })
    if (error) return { error: "Couldn't save the test case. Please try again." }
  }

  revalidatePath(`/prompts/${promptId}`)
  return {}
}

export async function deleteTestCase(promptId: string, caseId: string): Promise<ActionResult> {
  const user = await requireSession()
  if (isDemoUser(user)) return { error: DEMO_TESTS_LOCKED_MESSAGE }

  const supabase = await createClient()
  const { error } = await supabase
    .from("prompt_test_cases")
    .delete()
    .eq("id", caseId)
    .eq("prompt_id", promptId)
    .eq("user_id", user.id)
  if (error) return { error: "Couldn't delete the test case. Please try again." }

  revalidatePath(`/prompts/${promptId}`)
  return {}
}

/** Runs every test case against one model and saves the scores. */
export async function runPromptTests(promptId: string, model: string): Promise<ActionResult & { runId?: string }> {
  const user = await requireSession()
  if (isDemoUser(user)) return { error: DEMO_TESTS_LOCKED_MESSAGE }
  if (!IdSchema.safeParse(promptId).success) return { error: "Prompt not found." }

  const selected = findTestModel(model)
  if (!selected) return { error: "Choose a model to test." }

  const supabase = await createClient()
  const [{ data: prompt }, cases] = await Promise.all([
    // The saved version's own text is what gets tested, so a score always
    // belongs to exactly the version it's filed under.
    supabase
      .from("prompts")
      .select("id, prompt_versions(id, version_number, prompt_text)")
      .eq("id", promptId)
      .eq("user_id", user.id)
      .order("version_number", { referencedTable: "prompt_versions", ascending: false })
      .limit(1, { referencedTable: "prompt_versions" })
      .maybeSingle(),
    listTestCases(user.id, promptId),
  ])

  const version = prompt?.prompt_versions[0]
  if (!prompt || !version) return { error: "Prompt not found." }
  if (cases.length === 0) return { error: "Add a test case first." }
  if (cases.length > MAX_TEST_CASES) return { error: `A run can have up to ${MAX_TEST_CASES} test cases.` }

  for (const testCase of cases) {
    const missing = missingVariables(version.prompt_text, testCase)
    if (missing.length > 0) {
      return { error: `"${testCase.name}" has no value for ${missing.join(", ")}. Edit the test case and run again.` }
    }
  }

  const remaining = await remainingDailyAiBudgetUsd(supabase, user)
  if (remaining <= 0) return { error: DAILY_CAP_MESSAGE }
  const maxCost = maxRunCostUsd(selected.model, version.prompt_text, cases)
  if (maxCost > remaining) {
    return {
      error: `This run could cost up to $${maxCost.toFixed(2)}, but you have $${remaining.toFixed(2)} of today's AI limit left. Choose a cheaper model, remove some test cases, or try again tomorrow.`,
    }
  }

  const { data: run, error: runError } = await supabase
    .from("prompt_test_runs")
    .insert({
      user_id: user.id,
      prompt_id: promptId,
      prompt_version_id: version.id,
      version_number: version.version_number,
      provider: selected.provider,
      model: selected.model,
      grader_model: GRADER_MODEL,
    })
    .select("id")
    .single()
  if (runError || !run) return { error: "Couldn't start the run. Please try again." }

  const provider = getAIProvider(selected.provider, selected.model)
  const grader = getAIProvider("anthropic", GRADER_MODEL)
  let unsaved = 0

  // Each result is saved as it finishes, so a timeout keeps what's done.
  await forEachLimited(cases, CONCURRENT_CASES, async ({ id, ...testCase }) => {
    const outcome = await runTestCase({
      userId: user.id,
      promptText: version.prompt_text,
      testCase,
      provider,
      grader,
      log: logAiUsage,
    })
    const { error } = await supabase.from("prompt_test_results").insert({
      run_id: run.id,
      test_case_id: id,
      case_snapshot: testCase,
      output: outcome.output,
      score: outcome.score,
      reason: outcome.reason,
      error: outcome.error,
      cost_usd: outcome.costUsd,
      latency_ms: outcome.latencyMs,
    })
    if (error) {
      console.error("runPromptTests: saving a result failed", run.id, error)
      unsaved += 1
    }
  })

  await logAuditEvent({
    userId: user.id,
    action: "prompt_tests.run",
    objectType: "prompt",
    objectId: promptId,
    newValue: { version: version.version_number, model: selected.model, cases: cases.length },
  })

  revalidatePath(`/prompts/${promptId}`)
  return unsaved > 0
    ? { runId: run.id, error: `${unsaved} of ${cases.length} results couldn't be saved.` }
    : { runId: run.id }
}

/** The model's answers for one run, by result id. Loaded on demand because they can be long. */
export async function getTestRunOutputs(runId: string): Promise<Record<string, string>> {
  await requireSession()
  const supabase = await createClient()
  // Row-level security limits this to the user's own runs.
  const { data } = await supabase.from("prompt_test_results").select("id, output").eq("run_id", runId)
  return Object.fromEntries((data ?? []).map((r) => [r.id, r.output ?? ""]))
}
