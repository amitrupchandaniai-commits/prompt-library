// Tries every prompt in a pack on Haiku 5.5 and Sonnet 5.5 with its example
// input, grades every answer from 0 to 10, and saves the result to the
// database named in .env.local: each model's lowest score across its runs, the
// higher of those two as the test score, and the better model's best answer as
// the example. Needs the service role key, so only the admin can run it.
//
// Every run's score, with the grader's reason and the full answer, is also added to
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
//          --runs 3     try each prompt 3 times on each model (1 if left out)
//          --only 16,17,44   only the prompts at these positions in the pack,
//                            whether or not they already have a score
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
  parsePositions,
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
      runs: { type: "string" },
      only: { type: "string" },
    },
  })
  const slug = positionals[0]
  if (!slug) fail("Usage: npm run test-pack -- <pack-slug> [--run]")
  const budgetUsd = opts.budget === undefined ? PACK_TEST_BUDGET_USD : Number(opts.budget)
  if (!(budgetUsd > 0)) fail("--budget must be a number of dollars above 0.")
  const limit = opts.limit === undefined ? Infinity : Number(opts.limit)
  if (!(limit >= 1)) fail("--limit must be 1 or more.")
  const runs = opts.runs === undefined ? 1 : Number(opts.runs)
  if (!Number.isInteger(runs) || runs < 1 || runs > 10) fail("--runs must be a whole number from 1 to 10.")
  const only = opts.only === undefined ? null : parsePositions(opts.only)
  if (opts.only !== undefined && !only) fail("--only must be prompt positions separated by commas, for example --only 16,17,44.")
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY || !process.env.ANTHROPIC_API_KEY) {
    fail("Missing NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY or ANTHROPIC_API_KEY in .env.local")
  }

  const supabase = createServiceClient()
  const { data: pack, error: packError } = await supabase.from("packs").select("id, name").eq("slug", slug).maybeSingle()
  if (packError) fail(`Couldn't read the pack: ${packError.message}`)
  if (!pack) fail(`There's no pack with the slug "${slug}".`)

  const { data, error } = await supabase
    .from("pack_prompts")
    .select("id, position, title, purpose, prompt_text, example_input, test_score")
    .eq("pack_id", pack.id)
    .order("section")
    .order("position")
  if (error) fail(`Couldn't read the prompts (has migration 0023 been applied?): ${error.message}`)

  const noSuch = (only ?? []).filter((position) => !data.some((p) => p.position === position))
  if (noSuch.length > 0) fail(`This pack has no prompt at position ${noSuch.join(", ")}.`)
  // Positions named with --only are tested even if they already have a score.
  const untested = only
    ? data.filter((p) => only.includes(p.position))
    : data.filter((p) => opts.redo || p.test_score === null)
  const broken = untested.filter((p) => untestableReason(p))
  const described = untested.filter((p) => describesMissingData(p.example_input))
  const prompts = untested
    .filter((p) => !broken.includes(p) && !(opts["skip-described"] && described.includes(p)))
    .slice(0, limit)

  console.log(`Database: ${new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).host}`)
  console.log(
    only
      ? `Pack: ${pack.name}, ${data.length} prompts, only positions ${only.join(", ")}`
      : `Pack: ${pack.name}, ${data.length} prompts, ${data.length - untested.length} already scored and skipped`
  )
  console.log(
    `To test: ${prompts.length} on ${PACK_TEST_MODELS.join(" and ")}, ${runs === 1 ? "once" : `${runs} times`} each, graded by ${GRADER_MODEL}`
  )
  console.log(`Most it could cost: $${prompts.reduce((sum, p) => sum + maxPromptCostUsd(p, runs), 0).toFixed(2)}. Budget: $${budgetUsd.toFixed(2)}`)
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
  const [haiku, sonnet] = PACK_TEST_MODELS
  const summary = await runPackTests({
    prompts,
    budgetUsd,
    runs,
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
    save: async (id, result) => {
      const { error } = await supabase
        .from("pack_prompts")
        .update({
          example_output: result.output,
          test_score: result.score,
          best_model: result.model,
          haiku_score: result.scores[haiku],
          sonnet_score: result.scores[sonnet],
          test_runs: result.runs,
        })
        .eq("id", id)
      if (error) {
        throw new Error(`Couldn't save a result, so the run stopped early (has migration 0032 been applied?): ${error.message}`)
      }
    },
    onResult: (prompt, outcomes, spentUsd) => {
      appendFileSync(resultsFile, resultLines(prompt, outcomes, new Date().toISOString()))
      console.log(`$${spentUsd.toFixed(3)}  ${prompt.title}`)
      for (const { model, outcome, run } of outcomes) {
        console.log(`  ${model}${run ? ` run ${run}` : ""} ${outcome.score ?? "no score"}: ${outcome.reason ?? outcome.error}`)
      }
    },
  })

  console.log(`\nSaved ${summary.saved}. Spent $${summary.spentUsd.toFixed(2)}. Reasons and answers: ${resultsFile}`)
  if (summary.unscored.length > 0) console.log(`No score, nothing saved: ${summary.unscored.join(", ")}`)
  if (summary.notRun.length > 0) console.log(`Stopped at the budget. Not run: ${summary.notRun.join(", ")}`)
}

main().catch((err) => fail(err instanceof Error ? err.message : String(err)))
