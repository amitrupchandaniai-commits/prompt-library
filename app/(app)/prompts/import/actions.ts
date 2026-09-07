"use server"

import { revalidatePath } from "next/cache"
import { requireSession } from "@/lib/dal"
import { createClient } from "@/lib/supabase/server"
import { logAuditEvent } from "@/lib/audit"
import { slugify } from "@/lib/slugify"
import { detectVariables } from "@/lib/variables"
import { embedPrompt, embeddableContent } from "@/lib/ai/embed-prompt"
import { syncTags } from "@/lib/prompts/sync-tags"
import { parseImportFile, type ImportFormat } from "@/lib/export/import"
import { ImportedPromptSchema } from "@/lib/validations/import"

export type ImportState = {
  imported: number
  updated: number
  skipped: { row: number; reason: string }[]
  error?: string
} | undefined

function detectFormat(filename: string): ImportFormat | null {
  const ext = filename.split(".").pop()?.toLowerCase()
  if (ext === "json") return "json"
  if (ext === "csv") return "csv"
  if (ext === "txt") return "txt"
  return null
}

export async function importPrompts(_prevState: ImportState, formData: FormData): Promise<ImportState> {
  const user = await requireSession()
  const supabase = await createClient()

  const file = formData.get("file")
  if (!(file instanceof File) || file.size === 0) {
    return { imported: 0, updated: 0, skipped: [], error: "Choose a file to import" }
  }

  const format = detectFormat(file.name)
  if (!format) {
    return { imported: 0, updated: 0, skipped: [], error: "Unsupported file type — use .json, .csv, or .txt" }
  }

  const text = await file.text()
  const rows = parseImportFile(format, text, file.name)

  const { data: categories } = await supabase.from("categories").select("id, name")
  const categoryByName = new Map((categories ?? []).map((c) => [c.name.toLowerCase(), c.id]))

  let imported = 0
  let updated = 0
  const skipped: { row: number; reason: string }[] = []

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]
    if (!row.success) {
      skipped.push({ row: i + 1, reason: row.reason })
      continue
    }

    const validated = ImportedPromptSchema.safeParse(row.prompt)
    if (!validated.success) {
      skipped.push({ row: i + 1, reason: validated.error.issues[0]?.message ?? "Invalid data" })
      continue
    }

    const data = validated.data
    const categoryId = data.categoryName ? (categoryByName.get(data.categoryName.toLowerCase()) ?? null) : null

    // A prompt with the same title already in this user's library is treated as
    // the same lineage — update it and record a new version, rather than creating
    // a same-titled duplicate row (that used to happen on re-importing an export).
    const { data: existingPrompt } = await supabase
      .from("prompts")
      .select("id, title, prompt_text")
      .eq("user_id", user.id)
      .ilike("title", data.title)
      .maybeSingle()

    let promptId: string

    if (existingPrompt) {
      const { error: updateError } = await supabase
        .from("prompts")
        .update({
          title: data.title,
          description: data.description || null,
          prompt_text: data.promptText,
          category_id: categoryId,
          use_case: data.useCase || null,
          difficulty: data.difficulty || null,
          instructions: data.instructions || null,
          notes: data.notes || null,
          variables: detectVariables(data.promptText),
        })
        .eq("id", existingPrompt.id)

      if (updateError) {
        skipped.push({ row: i + 1, reason: "Could not update the existing prompt" })
        continue
      }

      promptId = existingPrompt.id

      const textChanged =
        existingPrompt.title !== data.title || existingPrompt.prompt_text !== data.promptText
      if (textChanged) {
        const { data: lastVersion } = await supabase
          .from("prompt_versions")
          .select("version_number")
          .eq("prompt_id", promptId)
          .order("version_number", { ascending: false })
          .limit(1)
          .maybeSingle()

        await supabase.from("prompt_versions").insert({
          prompt_id: promptId,
          version_number: (lastVersion?.version_number ?? 0) + 1,
          title: data.title,
          prompt_text: data.promptText,
          change_source: "user_edit",
          created_by: user.id,
        })

        await embedPrompt(
          promptId,
          embeddableContent({ title: data.title, description: data.description, promptText: data.promptText })
        )
      }

      updated += 1
    } else {
      const baseSlug = slugify(data.title) || "imported-prompt"
      let slug = baseSlug
      let attempt = 1
      while (true) {
        const { data: slugMatch } = await supabase
          .from("prompts")
          .select("id")
          .eq("user_id", user.id)
          .eq("slug", slug)
          .maybeSingle()
        if (!slugMatch) break
        attempt += 1
        slug = `${baseSlug}-${attempt}`
      }

      const { data: created, error } = await supabase
        .from("prompts")
        .insert({
          user_id: user.id,
          title: data.title,
          slug,
          description: data.description || null,
          prompt_text: data.promptText,
          category_id: categoryId,
          use_case: data.useCase || null,
          difficulty: data.difficulty || null,
          instructions: data.instructions || null,
          notes: data.notes || null,
          variables: detectVariables(data.promptText),
        })
        .select("id")
        .single()

      if (error || !created) {
        skipped.push({ row: i + 1, reason: "Could not create the prompt" })
        continue
      }

      promptId = created.id

      await supabase.from("prompt_versions").insert({
        prompt_id: promptId,
        version_number: 1,
        title: data.title,
        prompt_text: data.promptText,
        change_source: "original",
        created_by: user.id,
      })

      await embedPrompt(
        promptId,
        embeddableContent({ title: data.title, description: data.description, promptText: data.promptText })
      )

      imported += 1
    }

    await syncTags(user.id, promptId, data.tags)
  }

  await logAuditEvent({
    userId: user.id,
    action: "import.completed",
    objectType: "prompts",
    newValue: { imported, updated, skipped: skipped.length },
  })

  revalidatePath("/prompts")
  return { imported, updated, skipped }
}
