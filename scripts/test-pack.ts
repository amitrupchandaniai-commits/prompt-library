// Tries every prompt in a pack on Haiku 5.5 and Sonnet 5.5 with its example
// input, grades both answers from 0 to 10, and saves the best one to the
// database named in .env.local. Needs the service role key, so only the admin
// can run it.
//
// Every score, with the grader's reason and the full answer, is also added to
// packs-private/test-results/<pack-slug>.jsonl. Git ignores that folder: it
// holds paid pack text and this repository is public.
//
// Shows the plan and the most it could cost unless you add --run.
//
//   npm run test-pack -- small-business
//   npm run test-pack -- small-business --run
//
// Options: --budget 3   stop before spending more than this many US dollars
//          --limit 2    only the first 2 prompts
//          --redo       also prompts that already have a score
//          --skip-described   leave out prompts whose example describes its
//                             data ("pasted list") instead of giving it
import { appendFileSync, mkdirSync } from "node:fs"
import { parseArgs } from "node:util"
import { getAIProvider } from "@/lib/ai"
import { logAiUsage } from "@/lib/ai/usage"
import {
  describesMissingData,
  maxPromptCostUsd,
  PACK_TEST_BUDGET_USD,
  PACK_TEST_MAX_TOKENS,
  PACK_TEST_MODELS,
  resultLines,
  runPackTests,
  untestableReason,
} from "@/lib/pack-tests"
import { runTestCase } from "@/lib/prompt-tests/run"
import { createServiceClient } from "@/lib/supabase/service"
import { GRADER_MODEL } from "@/lib/validations/prompt-tests"

function fail(message: string): never {
  console.error(message)
  process.exit(1)
}

async function main() {
  const { values: opts, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      run: { type: "boolean" },
      redo: { type: "boolean" },
      "skip-described": { type: "boolean" },
      budget: { type: "string" },
      limit: { type: "string" },
    },
  })
  const slug = positionals[0]
  if (!slug) fail("Usage: npm run test-pack -- <pack-slug> [--run]")
  const budgetUsd = opts.budget === undefined ? PACK_TEST_BUDGET_USD : Number(opts.budget)
  if (!(budgetUsd > 0)) fail("--budget must be a number of dollars above 0.")
  const limit = opts.limit === undefined ? Infinity : Number(opts.limit)
  if (!(limit >= 1)) fail("--limit must be 1 or more.")
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY || !process.env.ANTHROPIC_API_KEY) {
    fail("Missing NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY or ANTHROPIC_API_KEY in .env.local")
  }

  const supabase = createServiceClient()
  const { data: pack, error: packError } = await supabase.from("packs").select("id, name").eq("slug", slug).maybeSingle()
  if (packError) fail(`Couldn't read the pack: ${packError.message}`)
  if (!pack) fail(`There's no pack with the slug "${slug}".`)

  const { data, error } = await supabase
    .from("pack_prompts")
    .select("id, title, purpose, prompt_text, example_input, test_score")
    .eq("pack_id", pack.id)
    .order("section")
    .order("position")
  if (error) fail(`Couldn't read the prompts (has migration 0023 been applied?): ${error.message}`)

  const untested = data.filter((p) => opts.redo || p.test_score === null)
  const broken = untested.filter((p) => untestableReason(p))
  const described = untested.filter((p) => describesMissingData(p.example_input))
  const prompts = untested
    .filter((p) => !broken.includes(p) && !(opts["skip-described"] && described.includes(p)))
    .slice(0, limit)

  console.log(`Database: ${new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).host}`)
  console.log(`Pack: ${pack.name}, ${data.length} prompts, ${data.length - untested.length} already scored and skipped`)
  console.log(`To test: ${prompts.length} on ${PACK_TEST_MODELS.join(" and ")}, graded by ${GRADER_MODEL}`)
  console.log(`Most it could cost: $${prompts.reduce((sum, p) => sum + maxPromptCostUsd(p), 0).toFixed(2)}. Budget: $${budgetUsd.toFixed(2)}`)
  for (const p of broken) console.log(`Can't test "${p.title}": ${untestableReason(p)}`)
  if (described.length > 0) {
    console.log(`\n${described.length} examples describe their data instead of giving it, so expect weak answers:`)
    for (const p of described) console.log(`  ${p.title}`)
  }
  if (!opts.run) {
    console.log("\nNothing was run. Add --run to start.")
    return
  }

  // Made before anything is spent, so a folder that can't be written costs nothing.
  const resultsDir = "packs-private/test-results"
  mkdirSync(resultsDir, { recursive: true })
  const resultsFile = `${resultsDir}/${slug}.jsonl`
  appendFileSync(resultsFile, "")

  const grader = getAIProvider("anthropic", GRADER_MODEL)
  const summary = await runPackTests({
    prompts,
    budgetUsd,
    runModel: (prompt, testCase, model) =>
      runTestCase({
        // Not filed under a user, so it doesn't use up the admin's own monthly limit.
        userId: null,
        promptText: prompt.prompt_text,
        testCase,
        provider: getAIProvider("anthropic", model),
        grader,
        maxTokens: PACK_TEST_MAX_TOKENS,
        log: (entry) =>
          logAiUsage({ ...entry, feature: entry.feature === "prompt_test" ? "pack_test" : "pack_test_grader" }),
      }),
    save: async (id, best) => {
      const { error } = await supabase
        .from("pack_prompts")
        .update({ example_output: best.output, test_score: best.score, best_model: best.model })
        .eq("id", id)
      if (error) throw new Error(`Couldn't save a result, so the run stopped early: ${error.message}`)
    },
    onResult: (prompt, outcomes, spentUsd) => {
      appendFileSync(resultsFile, resultLines(prompt, outcomes, new Date().toISOString()))
      console.log(`$${spentUsd.toFixed(3)}  ${prompt.title}`)
      for (const { model, outcome } of outcomes) {
        console.log(`  ${model} ${outcome.score ?? "no score"}: ${outcome.reason ?? outcome.error}`)
      }
    },
  })

  console.log(`\nSaved ${summary.saved}. Spent $${summary.spentUsd.toFixed(2)}. Reasons and answers: ${resultsFile}`)
  if (summary.unscored.length > 0) console.log(`No score, nothing saved: ${summary.unscored.join(", ")}`)
  if (summary.notRun.length > 0) console.log(`Stopped at the budget. Not run: ${summary.notRun.join(", ")}`)
}

main().catch((err) => fail(err instanceof Error ? err.message : String(err)))
