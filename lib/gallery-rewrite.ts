import * as z from "zod"
import { estimateCostUsd } from "@/lib/ai/pricing"
import type { AIProvider } from "@/lib/ai/types"
import { AIOutputError } from "@/lib/ai/types"
import type { logAiUsage } from "@/lib/ai/usage"
import { upperBoundTokens } from "@/lib/costs/estimate"
import { packTestCase, parseExampleInput, type PackTestPrompt } from "@/lib/pack-tests"
import { GRADER_MAX_TOKENS, OVERHEAD_TOKENS } from "@/lib/prompt-tests/cost"
import { forEachLimited, type CaseOutcome } from "@/lib/prompt-tests/run"
import { GRADER_MODEL, type TestCaseInput } from "@/lib/validations/prompt-tests"
import { detectVariables } from "@/lib/variables"

export const REWRITE_MODEL = "claude-sonnet-5-5"
/** Writes the example answer. The cheapest model, so the example shows what any plan gets. */
export const ANSWER_MODEL = "claude-haiku-5-5"
/** For the whole job, every run added together. */
export const GALLERY_BUDGET_USD = 20
export const REWRITE_MAX_TOKENS = 6000
export const ANSWER_MAX_TOKENS = 8000
/** ai_usage_log features. The budget is checked against everything logged under them. */
export const GALLERY_FEATURES = ["gallery_rewrite", "gallery_test", "gallery_test_grader"] as const
const CONCURRENT = 3

export const FACTS_RULE =
  "Use only the facts I gave you. If something is missing, write [ADD: what's needed] instead of making it up."
export const LAST_WORDS = "Nothing else."
const SECTIONS = ["Context", "Objective", "Style", "Tone", "Audience", "Response"] as const
const MAX_PROMPT_CHARS = 4000
const MAX_EXAMPLE_CHARS = 4000

export type GalleryRow = {
  id: string
  title: string
  prompt_text: string
  use_case: string | null
  tags: string[]
}

export const RewriteSchema = z.object({
  title: z.string().describe("A plain, clear title of 3 to 8 words saying what the prompt produces"),
  description: z.string().describe("One sentence, under 160 characters, saying what the prompt produces and for whom"),
  promptText: z.string().describe("The rewritten prompt, in the six labelled parts"),
  exampleValues: z
    .array(z.object({ name: z.string().describe("A variable name from the prompt, without braces"), value: z.string() }))
    .describe("A realistic example value for every variable in the prompt"),
})
export type Rewrite = z.infer<typeof RewriteSchema>

// The example below is made up for this file. Pack text must never be copied here.
export const REWRITE_SYSTEM = `You rewrite weak, generic AI prompts into specific ones that a person can fill in and use straight away.

You get a weak prompt with its category, topic and angle. Keep its topic and angle, but make it one concrete job with one concrete result. Write the new prompt in exactly these six labelled parts, each starting on its own line, in this order:

Context: Who the user is and the situation, with every detail that changes from use to use written as a {{VARIABLE}}. Variable names are UPPER_CASE with underscores. Use 3 to 6 variables. Each one is something the user knows and can type in a line or two.
Objective: The one thing to produce.
Style: How to write it. This part must include this sentence, word for word: "${FACTS_RULE}"
Tone: The voice to use.
Audience: Who will read the result.
Response: The exact output format: the parts, their order and their lengths or counts. This part must end with the words "${LAST_WORDS}"

Rules:
- Write the prompt in the first person, as the user speaking to the AI ("I run...", "Write me...").
- Don't ask the AI to ask questions first. The prompt must produce the result in one go.
- Don't ask for anything the AI can't know from the variables, such as real statistics, prices, laws or names.
- No 30/60/90-day roadmaps, KPI lists or frameworks unless the result is truly that document.
- The title is plain words for what you get, such as "Bug report from an error message". Not "Topic - Type", no numbers, no colon.
- The example values are for one realistic, specific, made-up case. Give every variable a value with enough detail for a useful answer. Don't use placeholder text.

A made-up example of the shape (don't reuse its subject):

Context: I run {{SHOP_NAME}}, a {{SHOP_TYPE}}. A customer left this review: {{REVIEW_TEXT}}.
Objective: Write a public reply to the review.
Style: Plain and specific to what the customer said. ${FACTS_RULE}
Tone: Warm and calm, never defensive.
Audience: The customer, and other people reading reviews before they buy.
Response: One reply of 60 to 90 words, in a single paragraph, signed with the shop's name. ${LAST_WORDS}`

export function buildRewritePrompt(row: GalleryRow, category: string): string {
  return [
    `Category: ${category}`,
    `Topic: ${row.use_case ?? row.tags[0] ?? "not given"}`,
    `Angle: ${row.tags.slice(1).join(", ") || "not given"}`,
    `Old title: ${row.title}`,
    `Weak prompt:\n${row.prompt_text}`,
  ].join("\n")
}

/** { PRODUCT: "wallet", PRICE: "$35" } to "PRODUCT = wallet; PRICE = $35." */
export function formatExampleInput(values: Rewrite["exampleValues"]): string {
  const joined = values.map(({ name, value }) => `${name.trim()} = ${value.trim()}`).join("; ")
  return joined.endsWith(".") ? joined : joined + "."
}

/** Everything wrong with a rewrite. Empty means it can be tested and saved. */
export function rewriteProblems(rewrite: Rewrite): string[] {
  const problems: string[] = []
  const title = rewrite.title.trim()
  const text = rewrite.promptText.trim()

  if (title.length < 3 || title.length > 80) problems.push("the title must be 3 to 80 characters")
  if (/#\d+\s*$/.test(title) || / - /.test(title)) problems.push('the title still looks like "Topic - Type #1"')
  if (!rewrite.description.trim() || rewrite.description.length > 200) problems.push("the description must be one short sentence")
  if (text.length > MAX_PROMPT_CHARS) problems.push(`the prompt is over ${MAX_PROMPT_CHARS} characters`)

  const starts = SECTIONS.map((label) => text.search(new RegExp(`^${label}:`, "m")))
  if (starts.some((at) => at < 0)) {
    problems.push(`missing part: ${SECTIONS.filter((_, i) => starts[i] < 0).join(", ")}`)
  } else if (starts[0] !== 0 || starts.some((at, i) => i > 0 && at < starts[i - 1])) {
    problems.push(`the parts must come in this order: ${SECTIONS.join(", ")}`)
  } else {
    const part = (i: number) => text.slice(starts[i], starts[i + 1] ?? text.length)
    if (detectVariables(part(0)).length === 0) problems.push("Context has no {{VARIABLE}}")
    if (!part(2).includes(FACTS_RULE)) problems.push("Style doesn't include the facts rule word for word")
  }
  if (!text.endsWith(LAST_WORDS)) problems.push(`the prompt must end with "${LAST_WORDS}"`)

  const variables = detectVariables(text)
  const badNames = [...text.matchAll(/\{\{([^}]*)\}\}/g)].map((m) => m[1]).filter((name) => !/^[A-Z][A-Z0-9_]*$/.test(name))
  if (badNames.length > 0) problems.push(`variable names must be UPPER_CASE: ${badNames.join(", ")}`)
  // The old prompts used [BUSINESS/PROJECT]; only [ADD: ...] belongs in a new one.
  const brackets = (text.match(/\[[A-Z][A-Z_/ ]+\]/g) ?? []).filter((b) => !b.startsWith("[ADD"))
  if (brackets.length > 0) problems.push(`square-bracket placeholders left in: ${brackets.join(", ")}`)

  const example = formatExampleInput(rewrite.exampleValues)
  const parsed = parseExampleInput(example)
  if (example.length > MAX_EXAMPLE_CHARS) problems.push(`the example input is over ${MAX_EXAMPLE_CHARS} characters`)
  const missing = variables.filter((name) => !parsed[name]?.trim())
  if (missing.length > 0) problems.push(`the example input has no value for ${missing.join(", ")}`)
  // A value like "a; B = c" would be read back as two variables.
  const garbled = rewrite.exampleValues.filter(({ name, value }) => parsed[name.trim().toUpperCase()]?.replace(/\.$/, "") !== value.trim().replace(/\.$/, ""))
  if (missing.length === 0 && garbled.length > 0) {
    problems.push(`the example value for ${garbled.map((v) => v.name).join(", ")} can't be read back`)
  }
  return problems
}

/** The rewrite as the pack tests see a prompt, so both are graded on the same points. */
export function asTestPrompt(id: string, rewrite: Rewrite): PackTestPrompt {
  return {
    id,
    title: rewrite.title.trim(),
    purpose: rewrite.description.trim(),
    prompt_text: rewrite.promptText.trim(),
    example_input: formatExampleInput(rewrite.exampleValues),
  }
}

/**
 * The most one prompt can cost: the rewrite, the answer and the grading each
 * using their full limits, with the longest prompt and example allowed.
 */
export function maxGalleryPromptCostUsd(row: GalleryRow, category: string): number {
  const rewriteInput = upperBoundTokens(REWRITE_SYSTEM + buildRewritePrompt(row, category)) + OVERHEAD_TOKENS
  const answerInput = upperBoundTokens("x".repeat(MAX_PROMPT_CHARS + MAX_EXAMPLE_CHARS)) + OVERHEAD_TOKENS
  // The grader reads the sent prompt, the answer and its own checklist.
  const graderInput = answerInput + ANSWER_MAX_TOKENS + 1000
  return (
    estimateCostUsd(REWRITE_MODEL, rewriteInput, REWRITE_MAX_TOKENS) +
    estimateCostUsd(ANSWER_MODEL, answerInput, ANSWER_MAX_TOKENS) +
    estimateCostUsd(GRADER_MODEL, graderInput, GRADER_MAX_TOKENS)
  )
}

export type RewriteAttempt = { rewrite: Rewrite | null; error: string | null; costUsd: number }

/** Asks the model for one rewrite and logs the call. Never throws. */
export async function rewriteOne(opts: {
  row: GalleryRow
  category: string
  provider: AIProvider
  log: typeof logAiUsage
}): Promise<RewriteAttempt> {
  const { row, category, provider, log } = opts
  const call = { userId: null, feature: GALLERY_FEATURES[0], provider: provider.name, model: provider.model }
  try {
    const result = await provider.generateStructured({
      system: REWRITE_SYSTEM,
      prompt: buildRewritePrompt(row, category),
      schema: RewriteSchema,
      schemaName: "gallery_rewrite",
      maxTokens: REWRITE_MAX_TOKENS,
      effort: "medium",
    })
    const costUsd = await log({
      ...call,
      inputTokens: result.inputTokens,
      outputTokens: result.outputTokens,
      latencyMs: result.latencyMs,
    })
    return { rewrite: result.data, error: null, costUsd }
  } catch (err) {
    const usage = err instanceof AIOutputError ? err.usage : { inputTokens: 0, outputTokens: 0, latencyMs: 0 }
    const error = err instanceof Error ? err.message : "Unknown error"
    return { rewrite: null, error, costUsd: await log({ ...call, ...usage, error }) }
  }
}

export type GalleryResult = {
  row: GalleryRow
  /** "saved": the row was changed. Anything else: it was left exactly as it was. */
  status: "saved" | "rewrite_failed" | "invalid" | "unscored"
  problems: string[]
  rewrite: Rewrite | null
  outcome: CaseOutcome | null
  costUsd: number
}

export type GallerySummary = { results: GalleryResult[]; notRun: string[]; spentUsd: number }

/**
 * Rewrites, tests and saves each row. A row only starts if everything already
 * spent on the job, everything still running and the most the row could cost
 * all fit in the budget, so the total can't go over it.
 */
export async function rewriteGallery(opts: {
  rows: (GalleryRow & { category: string })[]
  budgetUsd: number
  /** Spent on the job by earlier runs. */
  alreadySpentUsd: number
  rewrite: (row: GalleryRow, category: string) => Promise<RewriteAttempt>
  test: (prompt: PackTestPrompt, testCase: TestCaseInput) => Promise<CaseOutcome>
  save: (row: GalleryRow, prompt: PackTestPrompt, output: string, score: number) => Promise<void>
  onResult?: (result: GalleryResult, spentUsd: number) => void
}): Promise<GallerySummary> {
  const summary: GallerySummary = { results: [], notRun: [], spentUsd: 0 }
  let reserved = 0
  let stopped = false
  let saveError: unknown
  const running = new Set<Promise<void>>()

  const doOne = async (row: GalleryRow & { category: string }): Promise<GalleryResult> => {
    const attempt = await opts.rewrite(row, row.category)
    const base = { row, rewrite: attempt.rewrite, outcome: null, costUsd: attempt.costUsd }
    if (!attempt.rewrite) return { ...base, status: "rewrite_failed", problems: [attempt.error ?? "no rewrite"] }

    const problems = rewriteProblems(attempt.rewrite)
    if (problems.length > 0) return { ...base, status: "invalid", problems }

    const prompt = asTestPrompt(row.id, attempt.rewrite)
    const outcome = await opts.test(prompt, packTestCase(prompt))
    const tested = { ...base, outcome, costUsd: attempt.costUsd + outcome.costUsd }
    if (outcome.score === null || !outcome.output?.trim()) {
      return { ...tested, status: "unscored", problems: [outcome.error ?? "no answer to score"] }
    }
    try {
      await opts.save(row, prompt, outcome.output, outcome.score)
    } catch (err) {
      // Work that can't be saved is wasted money, so don't buy more.
      stopped = true
      saveError = err
      return { ...tested, status: "unscored", problems: ["couldn't be saved"] }
    }
    return { ...tested, status: "saved", problems: [] }
  }

  await forEachLimited(opts.rows, CONCURRENT, async (row) => {
    const most = maxGalleryPromptCostUsd(row, row.category)
    const fits = () => opts.alreadySpentUsd + summary.spentUsd + reserved + most <= opts.budgetUsd
    while (!stopped && !fits() && running.size > 0) await Promise.race(running)
    if (stopped || !fits()) {
      stopped = true
      summary.notRun.push(row.title)
      return
    }
    reserved += most
    const work = doOne(row).then((result) => {
      reserved -= most
      summary.spentUsd += result.costUsd
      summary.results.push(result)
      opts.onResult?.(result, opts.alreadySpentUsd + summary.spentUsd)
    })
    running.add(work)
    try {
      await work
    } finally {
      running.delete(work)
    }
  })
  if (saveError) throw saveError
  return summary
}
