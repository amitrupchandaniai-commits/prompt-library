import "server-only"
import { createClient } from "@/lib/supabase/server"
import type { Json, Tables } from "@/types/database.types"
import type { TestRun } from "@/lib/prompt-tests/compare"
import type { TestCaseInput } from "@/lib/validations/prompt-tests"

export type TestCase = TestCaseInput & { id: string }

export function stringRecord(value: Json | undefined): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {}
  return Object.fromEntries(
    Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === "string")
  )
}

const strings = (value: Json | undefined): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : []

export function readSnapshot(value: Json): TestCaseInput {
  const s = value && typeof value === "object" && !Array.isArray(value) ? value : {}
  return {
    name: typeof s.name === "string" ? s.name : "Test case",
    inputValues: stringRecord(s.inputValues),
    inputText: typeof s.inputText === "string" ? s.inputText : "",
    expectedPoints: strings(s.expectedPoints),
    bannedContent: strings(s.bannedContent),
    formatRules: strings(s.formatRules),
  }
}

type TestCaseRow = Pick<
  Tables<"prompt_test_cases">,
  "id" | "name" | "input_values" | "input_text" | "expected_points" | "banned_content" | "format_rules"
>

/** Prompt and chain test cases store the same columns. */
export function readTestCase(row: TestCaseRow): TestCase {
  return {
    id: row.id,
    name: row.name,
    inputValues: stringRecord(row.input_values),
    inputText: row.input_text ?? "",
    expectedPoints: row.expected_points,
    bannedContent: row.banned_content,
    formatRules: row.format_rules,
  }
}

type TestResultRow = Pick<
  Tables<"prompt_test_results">,
  "id" | "test_case_id" | "case_snapshot" | "score" | "reason" | "error" | "cost_usd"
>

/** By test case name, so a run reads the same way every time. */
export function readTestResults(rows: TestResultRow[]): TestRun["results"] {
  return rows
    .map((r) => ({
      id: r.id,
      testCaseId: r.test_case_id,
      snapshot: readSnapshot(r.case_snapshot),
      score: r.score,
      reason: r.reason,
      error: r.error,
      costUsd: Number(r.cost_usd),
    }))
    .sort((a, b) => a.snapshot.name.localeCompare(b.snapshot.name, "en"))
}

export async function listTestCases(userId: string, promptId: string): Promise<TestCase[]> {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from("prompt_test_cases")
    .select("*")
    .eq("user_id", userId)
    .eq("prompt_id", promptId)
    .order("created_at", { ascending: true })

  if (error) throw error
  return (data ?? []).map(readTestCase)
}

/** Newest first. Answers are left out (they can be long); see getTestRunOutputs. */
export async function listTestRuns(userId: string, promptId: string, limit = 50): Promise<TestRun[]> {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from("prompt_test_runs")
    .select(
      "id, version_number, model, grader_model, created_at, prompt_test_results(id, test_case_id, case_snapshot, score, reason, error, cost_usd, created_at)"
    )
    .eq("user_id", userId)
    .eq("prompt_id", promptId)
    .order("created_at", { ascending: false })
    .limit(limit)

  if (error) throw error
  return (data ?? []).map((run) => ({
    id: run.id,
    versionNumber: run.version_number,
    model: run.model,
    graderModel: run.grader_model,
    createdAt: run.created_at,
    results: readTestResults(run.prompt_test_results),
  }))
}

/** What recent answers to this prompt cost, by model. Grading isn't included. */
export async function listAnswerCosts(userId: string, promptId: string): Promise<{ model: string; costUsd: number }[]> {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from("ai_usage_log")
    .select("model, cost_usd")
    .eq("user_id", userId)
    .eq("prompt_id", promptId)
    .in("feature", ["prompt_tester", "prompt_test"])
    .is("error", null)
    .order("created_at", { ascending: false })
    .limit(100)
  if (error) throw error
  return data.map((row) => ({ model: row.model, costUsd: Number(row.cost_usd) }))
}
