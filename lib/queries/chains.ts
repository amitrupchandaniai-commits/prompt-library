import "server-only"
import { z } from "zod"
import { createClient } from "@/lib/supabase/server"
import type { Json } from "@/types/database.types"
import type { ChainSnapshot, ChainStep } from "@/lib/chains/chain"
import type { TestRun } from "@/lib/prompt-tests/compare"
import { readTestCase, readTestResults, type TestCase } from "@/lib/queries/prompt-tests"
import { detectVariables } from "@/lib/variables"

export type ChainTestRun = TestRun & { steps: ChainSnapshot }

export async function listChains(userId: string) {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from("prompt_chains")
    .select("id, name, description, prompt_chain_steps(position, prompts(title))")
    .eq("user_id", userId)
    .order("updated_at", { ascending: false })
  if (error) throw error
  return data.map((chain) => ({
    id: chain.id,
    name: chain.name,
    description: chain.description,
    stepTitles: chain.prompt_chain_steps
      .sort((a, b) => a.position - b.position)
      .map((step) => step.prompts?.title ?? "Deleted prompt"),
  }))
}

export type Chain = { id: string; name: string; description: string | null; steps: ChainStep[] }

/** A chain with the latest saved version of each prompt in it, or null if it isn't this user's. */
export async function getChain(userId: string, chainId: string): Promise<Chain | null> {
  // Anything else in the address is a page that doesn't exist, not a database error.
  if (!z.uuid().safeParse(chainId).success) return null
  const supabase = await createClient()
  const { data: chain, error } = await supabase
    .from("prompt_chains")
    .select("id, name, description, prompt_chain_steps(position, prompt_id, input_variable)")
    .eq("id", chainId)
    .eq("user_id", userId)
    .maybeSingle()
  if (error) throw error
  if (!chain) return null

  const steps = chain.prompt_chain_steps.sort((a, b) => a.position - b.position)
  const { data: prompts, error: promptsError } = await supabase
    .from("prompts")
    .select("id, title, prompt_versions(id, version_number, prompt_text)")
    .eq("user_id", userId)
    .in("id", steps.flatMap((step) => step.prompt_id ?? []))
    .order("version_number", { referencedTable: "prompt_versions", ascending: false })
    .limit(1, { referencedTable: "prompt_versions" })
  if (promptsError) throw promptsError

  return {
    id: chain.id,
    name: chain.name,
    description: chain.description,
    steps: steps.map((step) => {
      const prompt = prompts.find((p) => p.id === step.prompt_id)
      const version = prompt?.prompt_versions[0]
      return {
        promptId: prompt?.id ?? null,
        promptVersionId: version?.id ?? null,
        versionNumber: version?.version_number ?? 0,
        title: prompt?.title ?? "Deleted prompt",
        promptText: version?.prompt_text ?? "",
        inputVariable: step.input_variable,
      }
    }),
  }
}

export type ChainPrompt = { id: string; title: string; variables: string[] }

/** The user's own prompts to build a chain from. */
export async function listChainPrompts(userId: string): Promise<ChainPrompt[]> {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from("prompts")
    .select("id, title, prompt_text")
    .eq("user_id", userId)
    .eq("is_archived", false)
    .order("title")
  if (error) throw error
  return data.map((p) => ({ id: p.id, title: p.title, variables: detectVariables(p.prompt_text) }))
}

export async function listChainTestCases(userId: string, chainId: string): Promise<TestCase[]> {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from("prompt_chain_test_cases")
    .select("*")
    .eq("user_id", userId)
    .eq("chain_id", chainId)
    .order("created_at", { ascending: true })
  if (error) throw error
  return data.map(readTestCase)
}

function readSteps(value: Json): ChainSnapshot {
  if (!Array.isArray(value)) return []
  return value.map((item) => {
    const s = item && typeof item === "object" && !Array.isArray(item) ? item : {}
    const text = (v: Json | undefined) => (typeof v === "string" ? v : null)
    return {
      promptId: text(s.promptId),
      promptVersionId: text(s.promptVersionId),
      versionNumber: typeof s.versionNumber === "number" ? s.versionNumber : 0,
      inputVariable: text(s.inputVariable),
    }
  })
}

/** Newest first. Answers are left out (they can be long); see getChainRunOutputs. */
export async function listChainTestRuns(userId: string, chainId: string, limit = 50): Promise<ChainTestRun[]> {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from("prompt_chain_test_runs")
    .select(
      "id, version_number, model, grader_model, created_at, steps, prompt_chain_test_results(id, test_case_id, case_snapshot, score, reason, error, cost_usd)"
    )
    .eq("user_id", userId)
    .eq("chain_id", chainId)
    .order("created_at", { ascending: false })
    .limit(limit)
  if (error) throw error
  return data.map((run) => ({
    id: run.id,
    versionNumber: run.version_number,
    model: run.model,
    graderModel: run.grader_model,
    createdAt: run.created_at,
    steps: readSteps(run.steps),
    results: readTestResults(run.prompt_chain_test_results),
  }))
}
