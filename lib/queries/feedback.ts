import "server-only"
import type { Feedback } from "@/lib/feedback"
import { createClient } from "@/lib/supabase/server"

type Row = { uses: number; thumbs_up: number; thumbs_down: number }

const toFeedback = (row: Row): Feedback => ({
  uses: Number(row.uses),
  thumbsUp: Number(row.thumbs_up),
  thumbsDown: Number(row.thumbs_down),
})

/** The signed-in user's own prompts that have been used or rated, by prompt id. */
export async function getPromptFeedback(): Promise<Map<string, Feedback>> {
  const supabase = await createClient()
  const { data, error } = await supabase.rpc("prompt_feedback")
  if (error) throw error
  return new Map(data.map((row) => [row.prompt_id, toFeedback(row)]))
}

/** Everyone's feedback on a pack, by pack prompt id. The database returns nothing unless the user is the admin. */
export async function getPackFeedback(packId: string): Promise<Map<string, Feedback>> {
  const supabase = await createClient()
  const { data, error } = await supabase.rpc("pack_prompt_feedback", { p_pack_id: packId })
  if (error) throw error
  return new Map(data.map((row) => [row.pack_prompt_id, toFeedback(row)]))
}

/** The signed-in user's own votes on pack prompts: true is thumbs up. */
export async function getMyPackVotes(userId: string): Promise<Map<string, boolean>> {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from("prompt_votes")
    .select("pack_prompt_id, is_up")
    .eq("user_id", userId)
    .eq("is_current", true)
    .not("pack_prompt_id", "is", null)
  if (error) throw error
  return new Map(data.map((row) => [row.pack_prompt_id as string, row.is_up]))
}
