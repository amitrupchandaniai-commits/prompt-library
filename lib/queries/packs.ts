import "server-only"
import { createClient } from "@/lib/supabase/server"

const PACK_SELECT = "id, slug, name, description, core_price_cents, kit_price_cents, is_published"

// Every query here uses the signed-in user's client: row-level security
// decides which packs and prompts come back.

export async function listPacks() {
  const supabase = await createClient()
  const [packs, counts] = await Promise.all([
    supabase.from("packs").select(PACK_SELECT).order("sort_order").order("name"),
    supabase.rpc("pack_prompt_counts"),
  ])
  if (packs.error) throw packs.error
  if (counts.error) throw counts.error
  return packs.data.map((pack) => ({ ...pack, counts: sectionCounts(counts.data, pack.id) }))
}

export async function getPack(slug: string) {
  const supabase = await createClient()
  const { data: pack, error } = await supabase.from("packs").select(PACK_SELECT).eq("slug", slug).maybeSingle()
  if (error) throw error
  if (!pack) return null

  const [prompts, counts] = await Promise.all([
    supabase
      .from("pack_prompts")
      .select("id, section, title, purpose, prompt_text, example_input, tip, framework, is_free_sample, example_output, test_score, best_model")
      .eq("pack_id", pack.id)
      .order("section")
      .order("position"),
    supabase.rpc("pack_prompt_counts"),
  ])
  if (prompts.error) throw prompts.error
  if (counts.error) throw counts.error
  return { ...pack, prompts: prompts.data, counts: sectionCounts(counts.data, pack.id) }
}

/** Null if it doesn't exist or this user can't read it. */
export async function getPackPromptText(id: string): Promise<string | null> {
  const supabase = await createClient()
  const { data } = await supabase.from("pack_prompts").select("prompt_text").eq("id", id).maybeSingle()
  return data?.prompt_text ?? null
}

export type PackPrompt = NonNullable<Awaited<ReturnType<typeof getPack>>>["prompts"][number]

function sectionCounts(rows: { pack_id: string; section: string; total: number }[], packId: string) {
  const total = (section: string) => Number(rows.find((r) => r.pack_id === packId && r.section === section)?.total ?? 0)
  return { core: total("core"), kit: total("kit") }
}
