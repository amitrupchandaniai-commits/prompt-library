import "server-only"
import { createClient } from "@/lib/supabase/server"
import { summarizeAccess } from "@/lib/billing/access"
import { STYLE_FIELD } from "@/lib/writing-style"

export type WritingStyle = { samples: string[]; profile: string; updated_at: string }

/** Whether the signed-in user has Pro right now. */
export async function hasPro(userId: string): Promise<boolean> {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from("entitlements")
    .select("pack_id, edition, expires_at")
    .eq("user_id", userId)
    .is("pack_id", null)
  if (error) throw error
  return summarizeAccess(data ?? []).isPro
}

/** The user's own style, or null. Row-level security returns nobody else's. */
export async function getWritingStyle(userId: string): Promise<WritingStyle | null> {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from("writing_styles")
    .select("samples, profile, updated_at")
    .eq("user_id", userId)
    .maybeSingle()
  if (error) {
    console.error("getWritingStyle failed", error)
    return null
  }
  return data
}

/** What the "Write in my style" switch should show for this user. */
export async function getStyleSwitch(userId: string): Promise<{ isPro: boolean; hasStyle: boolean }> {
  const isPro = await hasPro(userId)
  return { isPro, hasStyle: isPro && (await getWritingStyle(userId)) !== null }
}

/**
 * The profile to add to the instructions, or null. The switch being on is not
 * enough: Pro is checked again here, so a free user can't turn it on by hand.
 */
export async function styleProfileFor(userId: string, formData: FormData): Promise<string | null> {
  if (formData.get(STYLE_FIELD) !== "on") return null
  if (!(await hasPro(userId))) return null
  return (await getWritingStyle(userId))?.profile ?? null
}
