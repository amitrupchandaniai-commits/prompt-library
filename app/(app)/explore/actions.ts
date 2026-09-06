"use server"

import { revalidatePath } from "next/cache"
import { requireSession } from "@/lib/dal"
import { createClient } from "@/lib/supabase/server"
import { logAuditEvent } from "@/lib/audit"
import { slugify } from "@/lib/slugify"
import { detectVariables } from "@/lib/variables"
import { embedPrompt, embeddableContent } from "@/lib/ai/embed-prompt"
import { syncTags } from "@/lib/prompts/sync-tags"
import { getGalleryPromptById } from "@/lib/queries/gallery"

export async function saveGalleryPrompt(galleryPromptId: string): Promise<{ promptId: string }> {
  const user = await requireSession()
  const gallery = await getGalleryPromptById(galleryPromptId)
  if (!gallery) throw new Error("This gallery prompt no longer exists")

  const supabase = await createClient()
  const baseSlug = slugify(gallery.title) || "prompt"

  let slug = baseSlug
  let attempt = 1
  while (true) {
    const { data: existing } = await supabase
      .from("prompts")
      .select("id")
      .eq("user_id", user.id)
      .eq("slug", slug)
      .maybeSingle()
    if (!existing) break
    attempt += 1
    slug = `${baseSlug}-${attempt}`
  }

  const { data: created, error } = await supabase
    .from("prompts")
    .insert({
      user_id: user.id,
      title: gallery.title,
      slug,
      description: gallery.description,
      prompt_text: gallery.prompt_text,
      category_id: gallery.category_id,
      use_case: gallery.use_case,
      difficulty: gallery.difficulty,
      instructions: gallery.instructions,
      notes: gallery.notes,
      example_input: gallery.example_input,
      example_output: gallery.example_output,
      variables: detectVariables(gallery.prompt_text),
      is_original: false,
      gallery_prompt_id: gallery.id,
    })
    .select("id")
    .single()

  if (error || !created) {
    throw new Error("Could not save this prompt. Please try again.")
  }

  await syncTags(user.id, created.id, gallery.tags)

  await supabase.from("prompt_versions").insert({
    prompt_id: created.id,
    version_number: 1,
    title: gallery.title,
    prompt_text: gallery.prompt_text,
    change_source: "gallery",
    created_by: user.id,
  })

  await embedPrompt(
    created.id,
    embeddableContent({ title: gallery.title, description: gallery.description, promptText: gallery.prompt_text })
  )

  await logAuditEvent({
    userId: user.id,
    action: "gallery.saved",
    objectType: "prompt",
    objectId: created.id,
    newValue: { title: gallery.title, galleryPromptId: gallery.id },
  })

  revalidatePath("/explore")
  revalidatePath("/prompts")

  return { promptId: created.id }
}
