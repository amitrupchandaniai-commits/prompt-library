import type { SupabaseClient } from "@supabase/supabase-js"
import type { Database } from "@/types/database.types"
import type { CandidateAnalysis } from "./analyze"
import { checkForInjection } from "./security-filter"

/** "Few-Shot Prompting" and "few shot prompting" are the same technique. */
export const techniqueKey = (name: string) => name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "")

type Found = {
  techniques: CandidateAnalysis["techniques"]
  runId: string
  source: { id: string; name: string }
  sourceUrl: string
}

/** Adds new techniques to the list and counts known ones again. Returns how many were new. */
export async function saveTechniques(supabase: SupabaseClient<Database>, found: Found): Promise<number> {
  let added = 0
  const seen = new Set<string>()
  for (const { name, description, example } of found.techniques) {
    const key = techniqueKey(name)
    // Examples get copied into other prompts, so check what came back too.
    if (!key || seen.has(key) || !description.trim() || !example.trim()) continue
    if (!checkForInjection(`${name}\n${description}\n${example}`).safe) continue
    seen.add(key)

    const { data: known, error: readError } = await supabase
      .from("scout_techniques")
      .select("id, times_seen")
      .eq("name_key", key)
      .maybeSingle()
    if (readError) throw readError

    const { error } = known
      ? await supabase
          .from("scout_techniques")
          .update({ times_seen: known.times_seen + 1, last_seen_at: new Date().toISOString() })
          .eq("id", known.id)
      : await supabase.from("scout_techniques").insert({
          name: name.trim().slice(0, 100),
          name_key: key,
          description: description.trim(),
          example: example.trim(),
          run_id: found.runId,
          source_id: found.source.id,
          source_name: found.source.name,
          source_url: found.sourceUrl,
        })
    if (error) throw error
    if (!known) added += 1
  }
  return added
}
