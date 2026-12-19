"use server"

import { revalidatePath } from "next/cache"
import { getAIProvider } from "@/lib/ai"
import { failedCallUsage, finishAiRun, startAiRun } from "@/lib/ai/limits"
import { logAiUsage } from "@/lib/ai/usage"
import { estimateMaxCostUsd } from "@/lib/costs/estimate"
import { requireSession } from "@/lib/dal"
import { isDemoUser } from "@/lib/demo"
import { hasPro } from "@/lib/queries/writing-style"
import { createClient } from "@/lib/supabase/server"
import {
  buildStylePrompt,
  capProfile,
  MAX_SAMPLES,
  readSamples,
  STYLE_FEATURE,
  STYLE_MAX_TOKENS,
  STYLE_MODEL,
  STYLE_SYSTEM,
  StyleProfileSchema,
} from "@/lib/writing-style"

export type StyleFormState = { error?: string; saved?: boolean } | undefined

const DEMO_MESSAGE = "The demo account can't save a writing style."

/**
 * Makes the style profile from the samples and stores both. It is one AI run:
 * it counts toward the user's monthly AI limit and the site's daily cap.
 */
export async function saveWritingStyle(_prev: StyleFormState, formData: FormData): Promise<StyleFormState> {
  const user = await requireSession()
  if (isDemoUser(user)) return { error: DEMO_MESSAGE }
  if (!(await hasPro(user.id))) return { error: "Write in my style is a Pro feature." }

  const read = readSamples(Array.from({ length: MAX_SAMPLES }, (_, i) => formData.get(`sample${i + 1}`)))
  if ("error" in read) return { error: read.error }

  const prompt = buildStylePrompt(read.samples)
  const provider = getAIProvider("anthropic", STYLE_MODEL)
  const run = await startAiRun(
    user,
    STYLE_FEATURE,
    estimateMaxCostUsd(provider.model, STYLE_SYSTEM + prompt, STYLE_MAX_TOKENS)
  )
  if (run.error !== undefined) return { error: run.error }

  let gaveResult = false
  try {
    const result = await provider.generateStructured({
      system: STYLE_SYSTEM,
      prompt,
      schema: StyleProfileSchema,
      schemaName: "writing_style_profile",
      maxTokens: STYLE_MAX_TOKENS,
      effort: "low",
    })
    await logAiUsage({
      userId: user.id,
      feature: STYLE_FEATURE,
      provider: result.provider,
      model: result.model,
      inputTokens: result.inputTokens,
      outputTokens: result.outputTokens,
      latencyMs: result.latencyMs,
    })

    const profile = capProfile(result.data.profile)
    if (!profile) return { error: "Couldn't describe your style from these samples. Try longer samples." }

    const supabase = await createClient()
    const { error } = await supabase
      .from("writing_styles")
      .upsert({ user_id: user.id, samples: read.samples, profile }, { onConflict: "user_id" })
    if (error) {
      console.error("saveWritingStyle failed", error)
      return { error: "Your style profile was written but couldn't be saved. Please try again." }
    }

    gaveResult = true
    revalidatePath("/settings")
    return { saved: true }
  } catch (err) {
    await logAiUsage({
      userId: user.id,
      feature: STYLE_FEATURE,
      provider: provider.name,
      model: provider.model,
      ...failedCallUsage(err),
      error: err instanceof Error ? err.message : "Unknown error",
    })
    return { error: "Couldn't write your style profile right now. Please try again." }
  } finally {
    await finishAiRun(run.runId, gaveResult)
  }
}

/** Removes the samples and the profile together. Allowed after Pro ends, too. */
export async function deleteWritingStyle(): Promise<{ error?: string }> {
  const user = await requireSession()
  if (isDemoUser(user)) return { error: DEMO_MESSAGE }

  const supabase = await createClient()
  const { error } = await supabase.from("writing_styles").delete().eq("user_id", user.id)
  if (error) {
    console.error("deleteWritingStyle failed", error)
    return { error: "Couldn't delete your writing style. Please try again." }
  }
  revalidatePath("/settings")
  return {}
}
