import "server-only"
import { createServiceClient } from "@/lib/supabase/service"
import { parseLibraryId } from "./library"

export type UseAction = "copy" | "run" | "mcp" | "extension"

/**
 * Counts one real use. The database checks that this user can read the prompt
 * and ignores the demo account. Never throws: failing to count must not stop
 * someone using their prompt.
 */
export async function recordPromptUse(userId: string, libraryId: string, action: UseAction): Promise<void> {
  const parsed = parseLibraryId(libraryId)
  if (!parsed) return
  try {
    const { error } = await createServiceClient().rpc("record_prompt_use", {
      p_user_id: userId,
      p_kind: parsed.kind,
      p_id: parsed.uuid,
      p_action: action,
    })
    if (error) throw error
  } catch (err) {
    console.error("recordPromptUse failed", err)
  }
}
