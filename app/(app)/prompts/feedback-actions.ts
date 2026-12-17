"use server"

import { revalidatePath } from "next/cache"
import * as z from "zod"
import { parseLibraryId } from "@/lib/api/library"
import { recordPromptUse } from "@/lib/api/uses"
import { requireSession } from "@/lib/dal"
import { isDemoUser } from "@/lib/demo"
import { createServiceClient } from "@/lib/supabase/service"

const FAILED = "Couldn't save your rating. Please try again."

/** `libraryId` is "prompt:<id>" or "pack:<id>" (lib/api/library.ts). */
export async function recordCopy(libraryId: string): Promise<void> {
  const user = await requireSession()
  await recordPromptUse(user.id, String(libraryId), "copy")
}

/** voteId is null when voting the same way again took a pack vote back. */
export async function ratePromptResult(
  libraryId: string,
  isUp: boolean
): Promise<{ voteId: string | null; error?: undefined } | { error: string }> {
  const user = await requireSession()
  if (isDemoUser(user)) return { error: "Ratings are off in the demo account." }
  const parsed = parseLibraryId(String(libraryId))
  if (!parsed || typeof isUp !== "boolean") return { error: FAILED }

  const { data, error } = await createServiceClient().rpc("vote_on_prompt", {
    p_user_id: user.id,
    p_kind: parsed.kind,
    p_id: parsed.uuid,
    p_is_up: isUp,
  })
  if (error) {
    console.error("ratePromptResult failed", error)
    return { error: FAILED }
  }
  revalidateFor(parsed)
  return { voteId: data }
}

export async function undoRating(libraryId: string, voteId: string): Promise<{ error?: string }> {
  const user = await requireSession()
  const parsed = parseLibraryId(String(libraryId))
  if (!parsed || !z.uuid().safeParse(voteId).success) return { error: FAILED }
  const { error } = await createServiceClient().from("prompt_votes").delete().eq("id", voteId).eq("user_id", user.id)
  if (error) {
    console.error("undoRating failed", error)
    return { error: FAILED }
  }
  revalidateFor(parsed)
  return {}
}

function revalidateFor({ kind, uuid }: { kind: "prompt" | "pack"; uuid: string }) {
  if (kind === "pack") revalidatePath("/packs/[slug]", "page")
  else revalidatePath(`/prompts/${uuid}`)
}
