import "server-only"
import { createServiceClient } from "@/lib/supabase/service"
import { detectVariables } from "@/lib/variables"

// Used by the MCP server and the Chrome extension's API. There is no session
// here, so the database functions take the user id and apply the same rule as
// row-level security: own prompts, plus pack prompts the user has unlocked.

export type LibraryHit = { id: string; title: string; description: string | null; source: string }
export type LibraryPrompt = LibraryHit & {
  text: string
  variables: string[]
  exampleInput: string | null
  tip: string | null
}

const ID_PATTERN = /^(prompt|pack):([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/

/** "pack:<uuid>" to its parts, or null. */
export function parseLibraryId(id: string): { kind: "prompt" | "pack"; uuid: string } | null {
  const match = id.toLowerCase().match(ID_PATTERN)
  return match ? { kind: match[1] as "prompt" | "pack", uuid: match[2] } : null
}

export async function searchLibrary(userId: string, query: string, limit = 20): Promise<LibraryHit[]> {
  const { data, error } = await createServiceClient().rpc("search_readable_prompts", {
    p_user_id: userId,
    p_query: query.slice(0, 200),
    p_limit: limit,
  })
  if (error) throw error
  return data.map((row) => ({
    id: `${row.kind}:${row.id}`,
    title: row.title,
    description: row.description,
    source: row.source,
  }))
}

/** Null if it doesn't exist or this user can't read it: callers shouldn't learn which. */
export async function getLibraryPrompt(userId: string, id: string): Promise<LibraryPrompt | null> {
  const parsed = parseLibraryId(id)
  if (!parsed) return null
  const { data, error } = await createServiceClient()
    .rpc("readable_prompts", { p_user_id: userId })
    .eq("kind", parsed.kind)
    .eq("id", parsed.uuid)
    .maybeSingle()
  if (error) throw error
  if (!data) return null
  return {
    id: `${data.kind}:${data.id}`,
    title: data.title,
    description: data.description,
    source: data.source,
    text: data.prompt_text,
    variables: detectVariables(data.prompt_text),
    exampleInput: data.example_input,
    tip: data.tip,
  }
}
