"use server"

import { revalidatePath } from "next/cache"
import * as z from "zod"
import { requireAdmin } from "@/lib/dal"
import { createClient } from "@/lib/supabase/server"
import { runPromptScout, DEFAULT_SCOUT_CONFIG } from "@/lib/scout/pipeline"
import { publishCandidate } from "@/lib/scout/publish-candidate"
import { logAuditEvent } from "@/lib/audit"
import { finishAiRun, startSiteAiRun } from "@/lib/ai/limits"
import { syncCandidateToSheets } from "@/lib/google/sync"
import { syncReviewColumnsFromSheets } from "@/lib/google/reverse-sync"

// Note: maxDuration can't be exported from a "use server" file (only async
// functions are allowed there) — it's set on app/(app)/prompt-scout/page.tsx
// instead, which is what actually governs a Server Action invoked from it.

/** Held against the site-wide cap while a run is going: four items at most (DEFAULT_SCOUT_CONFIG). */
const SCOUT_RUN_ESTIMATE_USD = 0.25

export async function startScoutRun(): Promise<{ runId: string }> {
  const user = await requireAdmin()
  const supabase = await createClient()

  const aiRun = await startSiteAiRun(user, "prompt_scout", SCOUT_RUN_ESTIMATE_USD)
  if (aiRun.error !== undefined) throw new Error(aiRun.error)

  const result = await runPromptScout(supabase, user.id, DEFAULT_SCOUT_CONFIG).finally(() =>
    finishAiRun(aiRun.runId, true)
  )

  await logAuditEvent({
    userId: user.id,
    action: "scout_run.started",
    objectType: "research_run",
    objectId: result.runId,
  })

  revalidatePath("/prompt-scout")
  revalidatePath("/prompt-scout/queue")
  revalidatePath("/prompt-scout/techniques")
  return result
}

export async function approveCandidate(candidateId: string): Promise<{ promptId: string }> {
  const user = await requireAdmin()
  const supabase = await createClient()

  const result = await publishCandidate(supabase, user.id, candidateId)

  // Best-effort: a stale "pending" row in the sheet until the next weekly
  // run is a worse UX than the small added latency here.
  try {
    await syncCandidateToSheets(supabase, user.id, candidateId)
  } catch (err) {
    console.error("syncCandidateToSheets: unexpected error", err)
  }

  revalidatePath("/prompt-scout/queue")
  revalidatePath("/prompts")
  revalidatePath("/dashboard")
  return result
}

export async function rejectCandidate(candidateId: string, notes?: string) {
  const user = await requireAdmin()
  const supabase = await createClient()

  await supabase
    .from("research_candidates")
    .update({ review_status: "rejected", reviewer_notes: notes || null })
    .eq("id", candidateId)

  await logAuditEvent({
    userId: user.id,
    action: "scout_candidate.rejected",
    objectType: "research_candidate",
    objectId: candidateId,
  })

  try {
    await syncCandidateToSheets(supabase, user.id, candidateId)
  } catch (err) {
    console.error("syncCandidateToSheets: unexpected error", err)
  }

  revalidatePath("/prompt-scout/queue")
}

export async function syncFromSheetsNow(): Promise<{ updated: number; skipped: number }> {
  const user = await requireAdmin()
  const supabase = await createClient()
  const result = await syncReviewColumnsFromSheets(supabase, user.id)
  revalidatePath("/prompt-scout/queue")
  revalidatePath("/prompts")
  return result
}

export async function deleteTechnique(id: string): Promise<{ error?: string }> {
  const user = await requireAdmin()
  if (!z.uuid().safeParse(id).success) return { error: "Technique not found." }
  const supabase = await createClient()
  const { data, error } = await supabase.from("scout_techniques").delete().eq("id", id).select("name")
  if (error) {
    console.error("deleteTechnique failed", error)
    return { error: "Couldn't delete the technique. Please try again." }
  }
  if (data.length > 0) {
    await logAuditEvent({
      userId: user.id,
      action: "scout_technique.deleted",
      objectType: "scout_technique",
      objectId: id,
      newValue: { name: data[0].name },
    })
  }
  revalidatePath("/prompt-scout/techniques")
  return {}
}
