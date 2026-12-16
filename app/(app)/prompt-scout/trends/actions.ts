"use server"

import { revalidatePath } from "next/cache"
import { requireAdmin } from "@/lib/dal"
import { createClient } from "@/lib/supabase/server"
import { detectTrends } from "@/lib/scout/detect-trends"
import { logAuditEvent } from "@/lib/audit"
import { finishAiRun, startSiteAiRun } from "@/lib/ai/limits"

/** Held against the site-wide cap while the single call is made. */
const TREND_RUN_ESTIMATE_USD = 0.05

export async function runTrendDetectionNow(): Promise<{ trendsFound: number }> {
  const user = await requireAdmin()
  const supabase = await createClient()

  const aiRun = await startSiteAiRun(user, "trend_detection", TREND_RUN_ESTIMATE_USD)
  if (aiRun.error !== undefined) throw new Error(aiRun.error)

  const trends = await detectTrends(supabase, user.id).finally(() => finishAiRun(aiRun.runId, true))

  await logAuditEvent({
    userId: user.id,
    action: "trends.detected",
    objectType: "trends",
    newValue: { trendsFound: trends.length },
  })

  revalidatePath("/prompt-scout/trends")
  return { trendsFound: trends.length }
}
