// Seeds the shared, admin-curated gallery_prompts table (browsable at /explore,
// saveable into a user's own library). Resumable: re-running only tops up
// categories that haven't reached --count yet, so bumping --count later and
// re-running grows the gallery incrementally rather than duplicating rows.
//
// Usage:
//   node --env-file=.env.local scripts/seed-gallery-prompts.mjs
//   node --env-file=.env.local scripts/seed-gallery-prompts.mjs --categories writing,coding --count 20
//   node --env-file=.env.local scripts/seed-gallery-prompts.mjs --dry-run
import { createClient } from "@supabase/supabase-js"
import Anthropic from "@anthropic-ai/sdk"
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod"
import { z } from "zod"

const url = process.env.NEXT_PUBLIC_SUPABASE_URL
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY
const anthropicKey = process.env.ANTHROPIC_API_KEY

if (!url || !serviceRoleKey) {
  console.error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.local")
  process.exit(1)
}
if (!anthropicKey) {
  console.error("Missing ANTHROPIC_API_KEY in .env.local")
  process.exit(1)
}

const MODEL = "claude-sonnet-5"
// Mirror of lib/ai/pricing.ts's claude-sonnet-5 rates — duplicated here since this
// is a standalone .mjs script that can't import the app's path-aliased TS modules.
const PRICE_PER_TOKEN = { input: 2 / 1_000_000, output: 10 / 1_000_000 }
// A full-detail gallery prompt (title/description/promptText/tags/useCase/
// difficulty/instructions/notes/exampleInput/exampleOutput) runs ~700-800 output
// tokens. Asking for too many at once in a single call risks the response getting
// truncated mid-JSON before it finishes (observed at 18/call with max_tokens 8192)
// — generate in small chunks instead so each call comfortably fits its token budget.
const CHUNK_SIZE = 6

const args = process.argv.slice(2)
const dryRun = args.includes("--dry-run")
const countArg = args.find((a) => a.startsWith("--count"))
const count = countArg ? Number(countArg.split("=")[1] ?? args[args.indexOf(countArg) + 1]) : 18
const categoriesArg = args.find((a) => a.startsWith("--categories"))
const restrictSlugs = categoriesArg
  ? (categoriesArg.split("=")[1] ?? args[args.indexOf(categoriesArg) + 1]).split(",").map((s) => s.trim())
  : null

const supabase = createClient(url, serviceRoleKey)
// Mirror of lib/ai/anthropic-provider.ts: only some Anthropic accounts (org keys
// tied to a specific workspace) require this header; harmless to omit otherwise.
const workspaceId = process.env.ANTHROPIC_WORKSPACE_ID
const anthropic = new Anthropic({
  apiKey: anthropicKey,
  defaultHeaders: workspaceId ? { "anthropic-workspace-id": workspaceId } : undefined,
})

const GalleryPromptSchema = z.object({
  title: z.string(),
  description: z.string(),
  promptText: z.string(),
  tags: z.array(z.string()).min(3).max(6),
  useCase: z.string(),
  difficulty: z.enum(["beginner", "intermediate", "advanced"]),
  instructions: z.string(),
  notes: z.string(),
  exampleInput: z.string(),
  exampleOutput: z.string(),
})
const GalleryBatchSchema = z.object({ prompts: z.array(GalleryPromptSchema) })

const SYSTEM_PROMPT = `You write practical, high-quality AI prompts for a personal prompt-library app.
Each prompt must be immediately usable by a real professional working in the given category.
Use realistic {{variable}} placeholders (double curly braces) anywhere the prompt needs the user's
own information (a name, a document, a number, a date, etc). Vary difficulty and sub-topic across
the batch — never produce two prompts about the same narrow topic. "instructions" is guidance for
how to use the prompt effectively; "notes" is a short caveat or tip; exampleInput/exampleOutput
should be a short, concrete illustration of the prompt in use.`

async function generateBatch(categoryName, wanted, avoidTitles) {
  const avoidNote =
    avoidTitles.length > 0
      ? `\n\nAlready covered in this category — do not repeat these topics or close variations of them:\n${avoidTitles.map((t) => `- ${t}`).join("\n")}`
      : ""

  const response = await anthropic.messages.parse({
    model: MODEL,
    max_tokens: 8192,
    system: SYSTEM_PROMPT,
    messages: [
      {
        role: "user",
        content: `Category: ${categoryName}\n\nGenerate exactly ${wanted} distinct prompts for this category.${avoidNote}`,
      },
    ],
    output_config: { format: zodOutputFormat(GalleryBatchSchema) },
  })

  if (!response.parsed_output) {
    throw new Error("Model response didn't match the expected schema")
  }

  return {
    prompts: response.parsed_output.prompts.slice(0, wanted),
    inputTokens: response.usage.input_tokens,
    outputTokens: response.usage.output_tokens,
  }
}

async function main() {
  const { data: categories, error } = await supabase
    .from("categories")
    .select("id, name, slug")
    .order("sort_order", { ascending: true })
  if (error) throw error

  const targets = restrictSlugs ? categories.filter((c) => restrictSlugs.includes(c.slug)) : categories

  let totalCreated = 0
  let totalCost = 0

  for (const category of targets) {
    // The whole category — including the initial count lookup — is wrapped so a
    // transient network blip (a single fetch failure, DNS hiccup, etc.) skips just
    // this category rather than killing the entire run; re-running the script
    // picks up any skipped/partial category via the same resumable count check.
    try {
      const { data: existingRows, error: countError } = await supabase
        .from("gallery_prompts")
        .select("title")
        .eq("category_id", category.id)
      if (countError) throw countError

      const seenTitles = (existingRows ?? []).map((r) => r.title)
      let remaining = count - seenTitles.length
      if (remaining <= 0) {
        console.log(`[${category.name}] already has ${seenTitles.length} — skipping`)
        continue
      }

      console.log(`[${category.name}] generating ${remaining} prompt(s) in chunks of ${CHUNK_SIZE}...`)

      while (remaining > 0) {
        const wanted = Math.min(CHUNK_SIZE, remaining)
        try {
          const { prompts, inputTokens, outputTokens } = await generateBatch(category.name, wanted, seenTitles)
          const cost = inputTokens * PRICE_PER_TOKEN.input + outputTokens * PRICE_PER_TOKEN.output
          totalCost += cost

          if (dryRun) {
            for (const p of prompts) console.log(`  (dry-run) ${p.title}`)
            console.log(`  [${category.name}] would insert ${prompts.length}, cost ~$${cost.toFixed(4)}`)
            totalCreated += prompts.length
            remaining -= prompts.length
            seenTitles.push(...prompts.map((p) => p.title))
            continue
          }

          const { error: insertError } = await supabase.from("gallery_prompts").insert(
            prompts.map((p) => ({
              category_id: category.id,
              title: p.title,
              description: p.description,
              prompt_text: p.promptText,
              tags: p.tags,
              use_case: p.useCase,
              difficulty: p.difficulty,
              instructions: p.instructions,
              notes: p.notes,
              example_input: p.exampleInput,
              example_output: p.exampleOutput,
            }))
          )
          if (insertError) throw insertError

          totalCreated += prompts.length
          remaining -= prompts.length
          seenTitles.push(...prompts.map((p) => p.title))
          console.log(`  [${category.name}] inserted ${prompts.length} (${remaining} left), cost ~$${cost.toFixed(4)}`)
        } catch (err) {
          console.error(`  [${category.name}] chunk failed, moving on:`, err.message)
          break
        }
      }
    } catch (err) {
      console.error(`[${category.name}] category failed, moving on:`, err.message)
    }
  }

  console.log(
    `\nDone. ${dryRun ? "Would create" : "Created"} ${totalCreated} gallery prompt(s). Total cost ~$${totalCost.toFixed(4)}.`
  )
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
