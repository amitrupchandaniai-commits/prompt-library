// Rewrites the weak gallery prompts (the ones with no example output) in the
// database named in .env.local. For each one, Sonnet 5.5 writes a new prompt in
// six labelled parts with a plain title and an example input, Haiku 5.5 answers
// it, and the pack-test grader scores the answer from 0 to 10. A prompt is only
// changed if every step worked. Needs the service role key, so only the admin
// can run it.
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
// Options: --limit 5            only this many prompts
//          --one-per-category   at most one prompt from each category
//          --budget 20          a lower total for the whole job, in US dollars
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs"
import { parseArgs } from "node:util"
import { getAIProvider } from "@/lib/ai"
import { logAiUsage } from "@/lib/ai/usage"
import {
  ANSWER_MAX_TOKENS,
  ANSWER_MODEL,
  GALLERY_BUDGET_USD,
  GALLERY_FEATURES,
  maxGalleryPromptCostUsd,
  REWRITE_MODEL,
  rewriteGallery,
  rewriteOne,
} from "@/lib/gallery-rewrite"
import { runTestCase } from "@/lib/prompt-tests/run"
import { createServiceClient } from "@/lib/supabase/service"
import { GRADER_MODEL } from "@/lib/validations/prompt-tests"

function fail(message: string): never {
  console.error(message)
  process.exit(1)
}

async function main() {
  const { values: opts } = parseArgs({
    options: {
      run: { type: "boolean" },
      "one-per-category": { type: "boolean" },
      budget: { type: "string" },
      limit: { type: "string" },
    },
  })
  const budgetUsd = opts.budget === undefined ? GALLERY_BUDGET_USD : Number(opts.budget)
  if (!(budgetUsd > 0 && budgetUsd <= GALLERY_BUDGET_USD)) fail(`--budget must be above 0 and at most ${GALLERY_BUDGET_USD}.`)
  const limit = opts.limit === undefined ? Infinity : Number(opts.limit)
  if (!(limit >= 1)) fail("--limit must be 1 or more.")
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY || !process.env.ANTHROPIC_API_KEY) {
    fail("Missing NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY or ANTHROPIC_API_KEY in .env.local")
  }

  const supabase = createServiceClient()
  const [weak, categories, spent] = await Promise.all([
    supabase.from("gallery_prompts").select("*").is("example_output", null).order("title").limit(1000),
    supabase.from("categories").select("id, name"),
    supabase.from("ai_usage_log").select("cost_usd").in("feature", [...GALLERY_FEATURES]).limit(10000),
  ])
  if (weak.error) fail(`Couldn't read the gallery prompts: ${weak.error.message}`)
  if (categories.error) fail(`Couldn't read the categories: ${categories.error.message}`)
  if (spent.error) fail(`Couldn't read what's been spent so far, so nothing was run: ${spent.error.message}`)
  if (spent.data.length === 10000) fail("Too many usage rows to add up safely, so nothing was run.")
  const alreadySpentUsd = spent.data.reduce((sum, row) => sum + Number(row.cost_usd), 0)

  const categoryName = new Map(categories.data.map((c) => [c.id, c.name]))
  const seen = new Set<string>()
  const chosen = weak.data
    .map((row) => ({ ...row, category: categoryName.get(row.category_id) ?? "General" }))
    .sort((a, b) => a.category.localeCompare(b.category) || a.title.localeCompare(b.title))
    .filter((row) => !opts["one-per-category"] || (!seen.has(row.category) && seen.add(row.category)))
    .slice(0, limit)

  const most = chosen.reduce((sum, row) => sum + maxGalleryPromptCostUsd(row, row.category), 0)
  console.log(`Database: ${new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).host}`)
  console.log(`Weak gallery prompts (no example output): ${weak.data.length}. Chosen for this run: ${chosen.length}`)
  console.log(`Rewritten by ${REWRITE_MODEL}, answered by ${ANSWER_MODEL}, graded by ${GRADER_MODEL}`)
  console.log(
    `Spent on this job so far: $${alreadySpentUsd.toFixed(2)} of $${budgetUsd.toFixed(2)}. Most this run could add: $${most.toFixed(2)}`
  )
  for (const row of chosen) console.log(`  ${row.category}: ${row.title}`)
  if (!opts.run) {
    console.log("\nNothing was run or changed. Add --run to start.")
    return
  }
  if (chosen.length === 0) return

  // Backups first: the table, then the file, then a check that both are there.
  const stamp = new Date().toISOString().replace(/[:.]/g, "-")
  const originals = chosen.map(({ category, ...row }) => ({ category, row }))
  const { error: backupError } = await supabase.from("gallery_prompts_backup").upsert(
    originals.map(({ row }) => ({ gallery_prompt_id: row.id, original: row })),
    // A prompt backed up by an earlier run keeps that first, true original.
    { onConflict: "gallery_prompt_id", ignoreDuplicates: true }
  )
  if (backupError) fail(`Couldn't back up to the database (has migration 0030 been applied?): ${backupError.message}`)
  const { count, error: countError } = await supabase
    .from("gallery_prompts_backup")
    .select("gallery_prompt_id", { count: "exact", head: true })
    .in("gallery_prompt_id", chosen.map((row) => row.id))
  if (countError || count !== chosen.length) fail("The database backup is incomplete, so nothing was changed.")
  mkdirSync("packs-private/gallery-backup", { recursive: true })
  const backupFile = `packs-private/gallery-backup/before-${stamp}.json`
  writeFileSync(backupFile, JSON.stringify(originals, null, 2), { flag: "wx" })
  console.log(`\nBacked up ${chosen.length} rows to gallery_prompts_backup and ${backupFile}`)

  const resultsDir = "packs-private/gallery-rewrite"
  mkdirSync(resultsDir, { recursive: true })
  const resultsFile = `${resultsDir}/results.jsonl`
  appendFileSync(resultsFile, "")

  const rewriter = getAIProvider("anthropic", REWRITE_MODEL)
  const answerer = getAIProvider("anthropic", ANSWER_MODEL)
  const grader = getAIProvider("anthropic", GRADER_MODEL)
  const summary = await rewriteGallery({
    rows: chosen,
    budgetUsd,
    alreadySpentUsd,
    rewrite: (row, category) => rewriteOne({ row, category, provider: rewriter, log: logAiUsage }),
    test: (prompt, testCase) =>
      runTestCase({
        userId: null,
        promptText: prompt.prompt_text,
        testCase,
        provider: answerer,
        grader,
        maxTokens: ANSWER_MAX_TOKENS,
        log: (entry) =>
          logAiUsage({ ...entry, feature: entry.feature === "prompt_test" ? GALLERY_FEATURES[1] : GALLERY_FEATURES[2] }),
      }),
    save: async (row, prompt, output, score) => {
      const { data, error } = await supabase
        .from("gallery_prompts")
        .update({
          title: prompt.title,
          description: prompt.purpose,
          prompt_text: prompt.prompt_text,
          example_input: prompt.example_input,
          example_output: output,
          test_score: score,
        })
        .eq("id", row.id)
        // Never overwrite a prompt that got an example some other way in the meantime.
        .is("example_output", null)
        .select("id")
      if (error || data.length !== 1) {
        throw new Error(`Couldn't save "${row.title}", so the run stopped early: ${error?.message ?? "the row had changed"}`)
      }
    },
    onResult: (result, spentUsd) => {
      const { row, rewrite, outcome } = result
      appendFileSync(
        resultsFile,
        JSON.stringify({
          at: new Date().toISOString(),
          id: row.id,
          status: result.status,
          problems: result.problems,
          costUsd: result.costUsd,
          before: { title: row.title, prompt_text: row.prompt_text },
          after: rewrite,
          score: outcome?.score ?? null,
          reason: outcome?.reason ?? null,
          output: outcome?.output ?? null,
        }) + "\n"
      )
      const what = result.status === "saved" ? `score ${outcome?.score}` : `left unchanged (${result.problems.join("; ")})`
      console.log(`$${spentUsd.toFixed(3)} total  $${result.costUsd.toFixed(3)}  ${row.title} -> ${rewrite?.title ?? "no rewrite"}: ${what}`)
    },
  })

  const saved = summary.results.filter((r) => r.status === "saved").length
  console.log(`\nChanged ${saved} of ${chosen.length}. This run cost $${summary.spentUsd.toFixed(3)}. Details: ${resultsFile}`)
  if (summary.notRun.length > 0) console.log(`Stopped at the budget. Not run: ${summary.notRun.join(", ")}`)
}

main().catch((err) => fail(err instanceof Error ? err.message : String(err)))
