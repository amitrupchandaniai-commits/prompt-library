// Rewrites the weak gallery prompts (the ones with no example output) in the
// database named in .env.local. For each one, Sonnet 5.5 writes a new prompt in
// six labelled parts with a plain title and an example input; Haiku 5.5 and
// Sonnet 5.5 both answer it; the pack-test grader scores both answers from 0 to
// 10 and the better one is kept. Each rewrite is told what else is in its
// category, so no two do the same job. A prompt is only changed if every step
// worked. Needs the service role key, so only the admin can run it.
//
// Before anything is changed or spent, every chosen row is copied to the
// gallery_prompts_backup table and to a JSON file in packs-private/, which git
// ignores. Before-and-after text, scores and costs go to
// packs-private/gallery-rewrite/results.jsonl.
//
// The whole job, every run added together, stops before $20.
//
// Shows the plan unless you add --run.
//
//   npm run rewrite-gallery -- --limit 5 --one-per-category
//   npm run rewrite-gallery -- --limit 5 --one-per-category --run
//
// A rewrite the checks refuse is asked for once more before the row is left.
//
// Options: --limit 5            only this many prompts
//          --one-per-category   at most one prompt from each category
//          --budget 20          a lower total for the whole job, in US dollars
//          --only "Debugging"   only prompts whose old title contains this
//          --max-score 5        with --redo: only prompts scored this or lower,
//                               and the new version is kept only if it
//                               scores higher
//          --titles "A|B"       with --redo: only prompts whose title now is one of these
//          --same-or-higher     with --redo: keep the new version only if it
//                               scores at least as high as the one it replaces
//          --setting "a florist"   set every example in this kind of business
//          --redo               instead of the weak prompts, rewrite again the
//                               ones already rewritten, from their backed-up
//                               originals
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { parseArgs } from "node:util"
import { getAIProvider } from "@/lib/ai"
import { logAiUsage } from "@/lib/ai/usage"
import {
  ANSWER_MAX_TOKENS,
  ANSWER_MODELS,
  EXAMPLE_SETTINGS,
  GALLERY_BUDGET_USD,
  GALLERY_FEATURES,
  maxGalleryPromptCostUsd,
  REWRITE_MODEL,
  rewriteGallery,
  rewriteOne,
  type TakenPrompt,
} from "@/lib/gallery-rewrite"
import { runTestCase } from "@/lib/prompt-tests/run"
import { createServiceClient } from "@/lib/supabase/service"
import { GRADER_MODEL } from "@/lib/validations/prompt-tests"
import type { Database } from "@/types/database.types"

type Row = Database["public"]["Tables"]["gallery_prompts"]["Row"]
const RESULTS_DIR = "packs-private/gallery-rewrite"
const RESULTS_FILE = `${RESULTS_DIR}/results.jsonl`

function fail(message: string): never {
  console.error(message)
  process.exit(1)
}

/** Example names from earlier runs, except for the rows about to be done again. */
function earlierNames(redoing: Set<string>): string[] {
  if (!existsSync(RESULTS_FILE)) return []
  const latest = new Map<string, string>()
  for (const line of readFileSync(RESULTS_FILE, "utf8").split("\n").filter(Boolean)) {
    const result = JSON.parse(line)
    if (result.status === "saved" && result.after?.exampleName) latest.set(result.id, result.after.exampleName)
  }
  return [...latest].filter(([id]) => !redoing.has(id)).map(([, name]) => name)
}

/** Everything logged for this job. Read a page at a time: the API returns at most 1,000 rows per request. */
async function spentSoFar(supabase: ReturnType<typeof createServiceClient>): Promise<number> {
  const PAGE = 1000
  let total = 0
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from("ai_usage_log")
      .select("cost_usd")
      .in("feature", [...GALLERY_FEATURES])
      .order("id")
      .range(from, from + PAGE - 1)
    if (error) fail(`Couldn't read what's been spent so far, so nothing was run: ${error.message}`)
    total += data.reduce((sum, row) => sum + Number(row.cost_usd), 0)
    if (data.length < PAGE) return total
  }
}

async function main() {
  const { values: opts } = parseArgs({
    options: {
      run: { type: "boolean" },
      redo: { type: "boolean" },
      "one-per-category": { type: "boolean" },
      budget: { type: "string" },
      limit: { type: "string" },
      only: { type: "string" },
      "max-score": { type: "string" },
      setting: { type: "string" },
      titles: { type: "string" },
      "same-or-higher": { type: "boolean" },
    },
  })
  const budgetUsd = opts.budget === undefined ? GALLERY_BUDGET_USD : Number(opts.budget)
  if (!(budgetUsd > 0 && budgetUsd <= GALLERY_BUDGET_USD)) fail(`--budget must be above 0 and at most ${GALLERY_BUDGET_USD}.`)
  const limit = opts.limit === undefined ? Infinity : Number(opts.limit)
  if (!(limit >= 1)) fail("--limit must be 1 or more.")
  const maxScore = opts["max-score"] === undefined ? null : Number(opts["max-score"])
  if (maxScore !== null && !(opts.redo && maxScore >= 0 && maxScore <= 10)) fail("--max-score needs --redo and a number from 0 to 10.")
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY || !process.env.ANTHROPIC_API_KEY) {
    fail("Missing NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY or ANTHROPIC_API_KEY in .env.local")
  }

  const supabase = createServiceClient()
  const [gallery, backups, categories, spent] = await Promise.all([
    supabase.from("gallery_prompts").select("*").limit(1000),
    supabase.from("gallery_prompts_backup").select("gallery_prompt_id, original").limit(1000),
    supabase.from("categories").select("id, name"),
    spentSoFar(supabase),
  ])
  if (gallery.data?.length === 1000 || backups.data?.length === 1000) fail("Too many gallery rows to read in one go, so nothing was run.")
  if (gallery.error) fail(`Couldn't read the gallery prompts: ${gallery.error.message}`)
  if (backups.error) fail(`Couldn't read the backups (has migration 0030 been applied?): ${backups.error.message}`)
  if (categories.error) fail(`Couldn't read the categories: ${categories.error.message}`)
  const alreadySpentUsd = spent

  const categoryName = new Map(categories.data.map((c) => [c.id, c.name]))
  const current = new Map(gallery.data.map((row) => [row.id, row]))
  const weak = gallery.data.filter((row) => row.example_output === null)
  // A redo starts again from the prompt as it was before the first rewrite.
  const titles = opts.titles?.split("|").map((t) => t.trim().toLowerCase()).filter(Boolean)
  if (titles && !opts.redo) fail("--titles needs --redo.")
  const rewritten = (id: string) => {
    const now = current.get(id)
    if (!now || now.example_output === null) return false
    if (titles && !titles.includes(now.title.trim().toLowerCase())) return false
    return maxScore === null || (now.test_score ?? 0) <= maxScore
  }
  const notFound = titles?.filter((t) => !gallery.data.some((row) => row.title.trim().toLowerCase() === t)) ?? []
  if (notFound.length > 0) fail(`No gallery prompt has this title: ${notFound.join(" | ")}`)
  const source = opts.redo
    ? backups.data.filter((b) => rewritten(b.gallery_prompt_id)).map((b) => b.original as unknown as Row)
    : weak
  const seen = new Set<string>()
  const chosen = source
    .map((row) => ({ ...row, category: categoryName.get(row.category_id) ?? "General" }))
    .sort((a, b) => a.category.localeCompare(b.category) || a.title.localeCompare(b.title))
    .filter((row) => !opts.only || row.title.toLowerCase().includes(opts.only.toLowerCase()))
    .filter((row) => !opts["one-per-category"] || (!seen.has(row.category) && seen.add(row.category)))
    .slice(0, limit)
  const chosenIds = new Set(chosen.map((row) => row.id))

  // What each category already offers: every prompt with an example, except the ones being redone.
  const taken = new Map<string, TakenPrompt[]>()
  const currentVersion = new Map<string, TakenPrompt & { score: number | null }>()
  for (const row of gallery.data) {
    if (row.example_output === null) continue
    const category = categoryName.get(row.category_id) ?? "General"
    const entry = { title: row.title, description: row.description, score: row.test_score }
    currentVersion.set(row.id, entry)
    taken.set(category, [...(taken.get(category) ?? []), entry])
  }
  // Each prompt's example setting comes from its place among all the prompts that were ever weak, so
  // it's the same on every run and prompts next to each other in a category get different ones.
  const everWeak = new Map<string, { id: string; title: string; category: string }>()
  for (const row of [...backups.data.map((b) => b.original as unknown as Row), ...weak]) {
    everWeak.set(row.id, { id: row.id, title: row.title, category: categoryName.get(row.category_id) ?? "General" })
  }
  const place = new Map(
    [...everWeak.values()]
      .sort((a, b) => a.category.localeCompare(b.category) || a.title.localeCompare(b.title))
      .map((row, i) => [row.id, i])
  )
  const jobs = chosen.map((row) => ({
    ...row,
    current: currentVersion.get(row.id),
    setting: opts.setting ?? EXAMPLE_SETTINGS[place.get(row.id)! % EXAMPLE_SETTINGS.length],
  }))

  const most = chosen.reduce((sum, row) => sum + maxGalleryPromptCostUsd(row, row.category), 0)
  console.log(`Database: ${new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).host}`)
  console.log(`Weak gallery prompts (no example output): ${weak.length}. Already rewritten: ${backups.data.filter((b) => current.get(b.gallery_prompt_id)?.example_output != null).length}`)
  console.log(`Chosen for this run${opts.redo ? " (rewriting again from the originals)" : ""}: ${chosen.length}`)
  console.log(`Rewritten by ${REWRITE_MODEL}, answered by ${ANSWER_MODELS.join(" and ")}, graded by ${GRADER_MODEL}`)
  console.log(
    `Spent on this job so far: $${alreadySpentUsd.toFixed(2)}. It stops before $${budgetUsd.toFixed(2)}. Most this run could add: $${most.toFixed(2)}`
  )
  for (const row of jobs) console.log(`  ${row.category}: ${row.title} [${row.setting}]`)
  if (!opts.run) {
    console.log("\nNothing was run or changed. Add --run to start.")
    return
  }
  if (chosen.length === 0) return

  // Backups first: the table, then the file, then a check that both are there.
  const stamp = new Date().toISOString().replace(/[:.]/g, "-")
  const { error: backupError } = await supabase.from("gallery_prompts_backup").upsert(
    chosen.map((row) => ({ gallery_prompt_id: row.id, original: current.get(row.id)! })),
    // A prompt backed up by an earlier run keeps that first, true original.
    { onConflict: "gallery_prompt_id", ignoreDuplicates: true }
  )
  if (backupError) fail(`Couldn't back up to the database: ${backupError.message}`)
  const { count, error: countError } = await supabase
    .from("gallery_prompts_backup")
    .select("gallery_prompt_id", { count: "exact", head: true })
    .in("gallery_prompt_id", [...chosenIds])
  if (countError || count !== chosen.length) fail("The database backup is incomplete, so nothing was changed.")
  mkdirSync("packs-private/gallery-backup", { recursive: true })
  const backupFile = `packs-private/gallery-backup/before-${stamp}.json`
  // The row as it is right now, which in a redo is the earlier rewrite.
  writeFileSync(backupFile, JSON.stringify(chosen.map((row) => current.get(row.id)), null, 2), { flag: "wx" })
  console.log(`\nBacked up ${chosen.length} rows to gallery_prompts_backup and ${backupFile}`)

  mkdirSync(RESULTS_DIR, { recursive: true })
  appendFileSync(RESULTS_FILE, "")

  const rewriter = getAIProvider("anthropic", REWRITE_MODEL)
  const grader = getAIProvider("anthropic", GRADER_MODEL)
  const summary = await rewriteGallery({
    rows: jobs,
    budgetUsd,
    alreadySpentUsd,
    taken,
    usedNames: earlierNames(chosenIds),
    keep: opts["same-or-higher"]
      ? (row, best) => best.score >= (row.current?.score ?? -1)
      : maxScore === null
        ? undefined
        : (row, best) => best.score > (row.current?.score ?? -1),
    rewrite: (row, category, brief) => rewriteOne({ row, category, brief, provider: rewriter, log: logAiUsage }),
    test: (prompt, testCase, model) =>
      runTestCase({
        userId: null,
        promptText: prompt.prompt_text,
        testCase,
        provider: getAIProvider("anthropic", model),
        grader,
        maxTokens: ANSWER_MAX_TOKENS,
        log: (entry) =>
          logAiUsage({ ...entry, feature: entry.feature === "prompt_test" ? GALLERY_FEATURES[1] : GALLERY_FEATURES[2] }),
      }),
    save: async (row, prompt, best) => {
      const update = supabase
        .from("gallery_prompts")
        .update({
          title: prompt.title,
          description: prompt.purpose,
          prompt_text: prompt.prompt_text,
          example_input: prompt.example_input,
          example_output: best.output,
          test_score: best.score,
        })
        .eq("id", row.id)
      // Outside a redo, never overwrite a prompt that got an example some other way in the meantime.
      const { data, error } = await (opts.redo ? update : update.is("example_output", null)).select("id")
      if (error || data.length !== 1) {
        throw new Error(`Couldn't save "${row.title}", so the run stopped early: ${error?.message ?? "the row had changed"}`)
      }
    },
    onResult: (result, spentUsd) => {
      const { row, rewrite, outcomes, best } = result
      appendFileSync(
        RESULTS_FILE,
        JSON.stringify({
          at: new Date().toISOString(),
          id: row.id,
          status: result.status,
          problems: result.problems,
          costUsd: result.costUsd,
          before: { title: row.title, prompt_text: row.prompt_text },
          after: rewrite,
          setting: result.setting,
          bestModel: best?.model ?? null,
          score: best?.score ?? null,
          answers: outcomes.map(({ model, outcome }) => ({ model, ...outcome })),
        }) + "\n"
      )
      const scores = outcomes.map(({ model, outcome }) => `${model} ${outcome.score ?? "no score"}`).join(", ")
      const what = result.status === "saved" ? scores : `left unchanged (${result.problems.join("; ")})`
      console.log(`$${spentUsd.toFixed(3)} total  $${result.costUsd.toFixed(3)}  ${row.title} -> ${rewrite?.title ?? "no rewrite"}: ${what}`)
    },
  })

  const saved = summary.results.filter((r) => r.status === "saved").length
  console.log(`\nChanged ${saved} of ${chosen.length}. This run cost $${summary.spentUsd.toFixed(3)}. Details: ${RESULTS_FILE}`)
  if (summary.notRun.length > 0) console.log(`Stopped at the budget. Not run: ${summary.notRun.join(", ")}`)
}

main().catch((err) => fail(err instanceof Error ? err.message : String(err)))
