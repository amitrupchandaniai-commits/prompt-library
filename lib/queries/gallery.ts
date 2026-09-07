import "server-only"
import { createClient } from "@/lib/supabase/server"

const GALLERY_SELECT =
  "id, title, description, prompt_text, tags, use_case, difficulty, category_id, categories(name, slug)"

export const GALLERY_PAGE_SIZE = 24

export async function listGalleryPrompts(opts: {
  categoryId?: string
  q?: string
  page?: number
}) {
  const supabase = await createClient()
  const page = Math.max(1, opts.page ?? 1)
  const from = (page - 1) * GALLERY_PAGE_SIZE
  const to = from + GALLERY_PAGE_SIZE - 1

  let query = supabase
    .from("gallery_prompts")
    .select(GALLERY_SELECT, { count: "exact" })
    .order("created_at", { ascending: false })
    .range(from, to)

  if (opts.categoryId) {
    query = query.eq("category_id", opts.categoryId)
  }

  if (opts.q && opts.q.trim().length > 0) {
    const term = opts.q.trim().replace(/[%_]/g, "")
    query = query.or(`title.ilike.%${term}%,prompt_text.ilike.%${term}%`)
  }

  const { data, error, count } = await query
  if (error) throw error
  return { prompts: data ?? [], count: count ?? 0 }
}

export async function getGalleryPromptDetail(id: string) {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from("gallery_prompts")
    .select("*, categories(name, slug)")
    .eq("id", id)
    .single()

  if (error) return null
  return data
}

export async function getGalleryPromptById(id: string) {
  const supabase = await createClient()
  const { data, error } = await supabase.from("gallery_prompts").select("*").eq("id", id).single()

  if (error) return null
  return data
}

export async function getSavedGalleryPromptIds(userId: string): Promise<Set<string>> {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from("prompts")
    .select("gallery_prompt_id")
    .eq("user_id", userId)
    .not("gallery_prompt_id", "is", null)

  if (error) throw error
  return new Set((data ?? []).map((row) => row.gallery_prompt_id!).filter(Boolean))
}
