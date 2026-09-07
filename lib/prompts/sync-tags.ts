import { createClient } from "@/lib/supabase/server"

/**
 * Best-effort: a tag failure should never take down prompt creation/editing,
 * since the prompt itself has already been saved by the time this runs.
 *
 * Batched rather than one query per tag name: a single select of the user's
 * existing tags (typically a few dozen at most) plus one batch insert for
 * whatever's missing, instead of a round trip per name — this runs once per
 * imported row on the bulk-import path, where the per-name version added up fast.
 */
export async function syncTags(userId: string, promptId: string, tagNames: string[]) {
  const supabase = await createClient()

  try {
    await supabase.from("prompt_tags").delete().eq("prompt_id", promptId)

    // De-dupe case-insensitively up front — two case variants of the same name
    // would otherwise both land in `missingNames` and collide on insert.
    const dedupedNames = [...new Map(tagNames.map((name) => [name.toLowerCase(), name])).values()]
    if (dedupedNames.length === 0) return

    const { data: userTags, error: tagsError } = await supabase
      .from("tags")
      .select("id, name")
      .eq("user_id", userId)
    if (tagsError) {
      console.error("syncTags: failed to load existing tags", tagsError)
      return
    }

    const existingIdByLowerName = new Map((userTags ?? []).map((t) => [t.name.toLowerCase(), t.id]))
    const tagIds: string[] = []
    const missingNames: string[] = []

    for (const name of dedupedNames) {
      const existingId = existingIdByLowerName.get(name.toLowerCase())
      if (existingId) {
        tagIds.push(existingId)
      } else {
        missingNames.push(name)
      }
    }

    if (missingNames.length > 0) {
      const { data: created, error: createError } = await supabase
        .from("tags")
        .insert(missingNames.map((name) => ({ user_id: userId, name })))
        .select("id")
      if (createError) {
        console.error("syncTags: failed to create tags", missingNames, createError)
      } else {
        tagIds.push(...(created ?? []).map((t) => t.id))
      }
    }

    if (tagIds.length === 0) return

    const { error: linkError } = await supabase
      .from("prompt_tags")
      .insert(tagIds.map((tagId) => ({ prompt_id: promptId, tag_id: tagId })))
    if (linkError) {
      console.error("syncTags: failed to link tags to prompt", promptId, linkError)
    }
  } catch (err) {
    console.error("syncTags: unexpected error", err)
  }
}
