import * as z from "zod"
import { estimateCostUsd } from "@/lib/ai/pricing"
import type { AIProvider } from "@/lib/ai/types"
import { AIOutputError } from "@/lib/ai/types"
import type { logAiUsage } from "@/lib/ai/usage"
import { upperBoundTokens } from "@/lib/costs/estimate"
import {
  packTestCase,
  parseExampleInput,
  pickBest,
  type BestResult,
  type ModelOutcome,
  type PackTestPrompt,
} from "@/lib/pack-tests"
import { GRADER_MAX_TOKENS, OVERHEAD_TOKENS } from "@/lib/prompt-tests/cost"
import { forEachLimited, type CaseOutcome } from "@/lib/prompt-tests/run"
import { GRADER_MODEL, type TestCaseInput } from "@/lib/validations/prompt-tests"
import { detectVariables } from "@/lib/variables"

export const REWRITE_MODEL = "claude-sonnet-5-5"
/** Both write an example answer; the better-scoring one is kept, as in the pack tests. */
export const ANSWER_MODELS = ["claude-haiku-5-5", "claude-sonnet-5-5"] as const
/** For the whole job, every run added together. */
export const GALLERY_BUDGET_USD = 20
export const REWRITE_MAX_TOKENS = 6000
export const ANSWER_MAX_TOKENS = 8000
/** ai_usage_log features. The budget is checked against everything logged under them. */
export const GALLERY_FEATURES = ["gallery_rewrite", "gallery_test", "gallery_test_grader"] as const
/** Categories worked on at once. Prompts in one category go one at a time, so each sees the ones before it. */
const CONCURRENT = 3
/** A rewrite refused by the checks is asked for once more before the row is given up on. */
const REWRITE_RETRIES = 1

export const FACTS_RULE =
  "Use only the facts I gave you. If something is missing, write [ADD: what's needed] instead of making it up."
export const LAST_WORDS = "Nothing else."
const SECTIONS = ["Context", "Objective", "Style", "Tone", "Audience", "Response"] as const
const MAX_PROMPT_CHARS = 4000
const MAX_EXAMPLE_CHARS = 4000
/** Titles and descriptions of a category's other prompts sent with each request, at most. */
const MAX_TAKEN = 60

/**
 * Where each example is set. Handed out in turn, so examples next to each other
 * (and all 18 in a category) are about different kinds of business.
 */
export const EXAMPLE_SETTINGS = [
  "a bicycle repair shop",
  "a veterinary clinic",
  "a wedding photography studio",
  "a commercial cleaning company",
  "a language school for adults",
  "a craft brewery",
  "a physiotherapy practice",
  "an independent bookshop",
  "a solar panel installer",
  "a children's swimming school",
  "a family-run hotel",
  "a mobile app studio",
  "a plant nursery",
  "an accounting firm for freelancers",
  "a food truck",
  "a furniture maker",
  "a yoga studio",
  "a local removals company",
  "an online tea shop",
  "a driving school",
  "an architecture practice",
  "a pet grooming salon",
  "a coffee roaster",
  "a recruitment agency for nurses",
  "a community theatre",
  "a car detailing business",
  "a skincare brand",
  "a plumbing and heating company",
  "a board game café",
  "a translation agency",
  "a florist",
  "a co-working space",
  "a climbing gym",
  "an optician",
  "a catering company",
  "a music school",
  "a print shop",
  "a travel agency for hiking trips",
  "an electrician's business",
  "a second-hand clothing shop",
] as const

export type GalleryRow = {
  id: string
  title: string
  prompt_text: string
  use_case: string | null
  tags: string[]
}

export type TakenPrompt = { title: string; description: string | null }

/** What one rewrite has to steer clear of, and where to set its example. */
export type RewriteBrief = {
  /** The category's other prompts. The rewrite must be a different job from all of them. */
  taken: TakenPrompt[]
  setting: string
  /** Made-up names already used in other examples. */
  usedNames: string[]
}

export const RewriteSchema = z.object({
  title: z.string().describe("A plain, clear title of 3 to 8 words saying what the prompt produces"),
  description: z.string().describe("One sentence, under 160 characters, saying what the prompt produces and for whom"),
  promptText: z.string().describe("The rewritten prompt, in the six labelled parts"),
  exampleName: z.string().describe("The made-up business, project or person name the example values use"),
  exampleValues: z
    .array(z.object({ name: z.string().describe("A variable name from the prompt, without braces"), value: z.string() }))
    .describe("A realistic example value for every variable in the prompt"),
})
export type Rewrite = z.infer<typeof RewriteSchema>

// The example below is made up for this file. Pack text must never be copied here.
export const REWRITE_SYSTEM = `You rewrite weak, generic AI prompts into specific ones that a person can fill in and use straight away.

You get a weak prompt with its category, topic and angle, and the titles of the prompts already in that category. Keep the weak prompt's topic, but make it one concrete job with one concrete result. Write the new prompt in exactly these six labelled parts, each starting on its own line, in this order:

Context: Who the user is and the situation, with every detail that changes from use to use written as a {{VARIABLE}}. Variable names are UPPER_CASE with underscores. Use 3 to 6 variables. Each one is something the user knows and can type in a line or two.
Objective: The one thing to produce.
Style: How to write it. This part must include this sentence, word for word: "${FACTS_RULE}"
Tone: The voice to use.
Audience: Who will read the result.
Response: The exact output format: the parts and their order, with a rough size for each. This part must end with the words "${LAST_WORDS}"

Rules:
- Write the prompt in the first person, as the user speaking to the AI ("I run...", "Write me...").
- Don't ask the AI to ask questions first. The prompt must produce the result in one go.
- Don't ask for anything the AI can't know from the variables, such as real statistics, prices, laws, names or what a named software product can do.
- No 30/60/90-day roadmaps, KPI lists or frameworks unless the result is truly that document.
- A different job from every prompt already in the category. Not the same task for another audience, under another name or in another format: someone reading the titles side by side must see at once why they'd pick each one. If the weak prompt's angle would overlap, choose another concrete job within its topic.
- Sizes in Response are generous ranges that are easy to stay inside, such as "about 100 to 180 words" or "4 to 7 bullet points". Never an exact count of sentences or words, never a limit per bullet, and no more than three size rules in all.
- The title and the prompt must work for any kind of business or person. Never name the example's kind of business, or anything particular to it, in the title or in the six parts: that belongs only in the example values, which fill the variables.
- The title is plain words for what you get, such as "Reply to a customer review". Not "Topic - Type", no numbers, no colon.

The example values:
- One realistic, specific, made-up case, set in the kind of business you're given. If the prompt isn't about a business, the case still involves that kind of business (for a coding prompt, the code is for it).
- Invent a fresh, distinctive name. Don't start it with a word that starts any of the names already used, and never use "Harbor".
- Give every variable a value with enough detail for a useful answer. Don't use placeholder text.

A made-up example of the shape (don't reuse its subject):

Context: I run {{SHOP_NAME}}, a {{SHOP_TYPE}}. A customer left this review: {{REVIEW_TEXT}}.
Objective: Write a public reply to the review.
Style: Plain and specific to what the customer said. ${FACTS_RULE}
Tone: Warm and calm, never defensive.
Audience: The customer, and other people reading reviews before they buy.
Response: One reply of about 50 to 100 words, in a single paragraph, signed with the shop's name. ${LAST_WORDS}`

export function buildRewritePrompt(row: GalleryRow, category: string, brief: RewriteBrief): string {
  const taken = brief.taken.slice(-MAX_TAKEN).map((p) => `- ${p.title}${p.description ? `: ${p.description}` : ""}`)
  return [
    `Category: ${category}`,
    `Topic: ${row.use_case ?? row.tags[0] ?? "not given"}`,
    `Angle: ${row.tags.slice(1).join(", ") || "not given"}`,
    `Old title: ${row.title}`,
    `Weak prompt:\n${row.prompt_text}`,
    `\nPrompts already in this category (yours must be a different job from each):\n${taken.join("\n") || "- none yet"}`,
    `\nSet the example in: ${brief.setting}`,
    `Names already used in other examples: ${brief.usedNames.join(", ") || "none yet"}`,
  ].join("\n")
}

/** { PRODUCT: "wallet", PRICE: "$35" } to "PRODUCT = wallet; PRICE = $35." */
export function formatExampleInput(values: Rewrite["exampleValues"]): string {
  const joined = values.map(({ name, value }) => `${name.trim()} = ${value.trim()}`).join("; ")
  return joined.endsWith(".") ? joined : joined + "."
}

/** Two example names are the same if their letters and digits match, whatever the case or punctuation. */
export function nameKey(name: string): string {
  return (name.toLowerCase().match(/[a-z0-9]+/g) ?? []).join(" ")
}

const sameText = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

/** Everything wrong with a rewrite. Empty means it can be tested and saved. */
export function rewriteProblems(rewrite: Rewrite, brief: Pick<RewriteBrief, "taken" | "usedNames">): string[] {
  const problems: string[] = []
  const title = rewrite.title.trim()
  const text = rewrite.promptText.trim()

  if (title.length < 3 || title.length > 80) problems.push("the title must be 3 to 80 characters")
  if (/#\d+\s*$/.test(title) || / - /.test(title)) problems.push('the title still looks like "Topic - Type #1"')
  if (brief.taken.some((p) => sameText(p.title, title))) problems.push("another prompt in the category has this title")
  if (!rewrite.description.trim() || rewrite.description.length > 200) problems.push("the description must be one short sentence")
  if (text.length > MAX_PROMPT_CHARS) problems.push(`the prompt is over ${MAX_PROMPT_CHARS} characters`)

  const key = nameKey(rewrite.exampleName)
  if (!key) problems.push("the example has no name")
  else if (brief.usedNames.some((used) => nameKey(used) === key)) {
    problems.push(`the example name "${rewrite.exampleName.trim()}" is already used`)
  }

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
  const garbled = rewrite.exampleValues.filter(
    ({ name, value }) => parsed[name.trim().toUpperCase()]?.replace(/\.$/, "") !== value.trim().replace(/\.$/, "")
  )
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
 * The most one prompt can cost: the rewrite and its retry, and an answer and a grading on
 * each answer model, all using their full limits, with the longest prompt,
 * example and list of other prompts allowed.
 */
export function maxGalleryPromptCostUsd(row: GalleryRow, category: string): number {
  const brief = { taken: [], setting: "x".repeat(60), usedNames: [] }
  // Up to MAX_TAKEN titles and descriptions, and a few hundred used names.
  const listsTokens = upperBoundTokens("x".repeat(MAX_TAKEN * 300 + 8000))
  const rewriteInput = upperBoundTokens(REWRITE_SYSTEM + buildRewritePrompt(row, category, brief)) + listsTokens + OVERHEAD_TOKENS
  const rewrites = 1 + REWRITE_RETRIES
  const answerInput = upperBoundTokens("x".repeat(MAX_PROMPT_CHARS + MAX_EXAMPLE_CHARS)) + OVERHEAD_TOKENS
  // The grader reads the sent prompt, the answer and its own checklist.
  const graderInput = answerInput + ANSWER_MAX_TOKENS + 1000
  return (
    rewrites * estimateCostUsd(REWRITE_MODEL, rewriteInput, REWRITE_MAX_TOKENS) +
    ANSWER_MODELS.reduce(
      (sum, model) =>
        sum +
        estimateCostUsd(model, answerInput, ANSWER_MAX_TOKENS) +
        estimateCostUsd(GRADER_MODEL, graderInput, GRADER_MAX_TOKENS),
      0
    )
  )
}

export type RewriteAttempt = { rewrite: Rewrite | null; error: string | null; costUsd: number }

/** Asks the model for one rewrite and logs the call. Never throws. */
export async function rewriteOne(opts: {
  row: GalleryRow
  category: string
  brief: RewriteBrief
  provider: AIProvider
  log: typeof logAiUsage
}): Promise<RewriteAttempt> {
  const { row, category, brief, provider, log } = opts
  const call = { userId: null, feature: GALLERY_FEATURES[0], provider: provider.name, model: provider.model }
  try {
    const result = await provider.generateStructured({
      system: REWRITE_SYSTEM,
      prompt: buildRewritePrompt(row, category, brief),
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
  /** The kind of business its example was set in. */
  setting: string
  /** "saved": the row was changed. Anything else: it was left exactly as it was. */
  status: "saved" | "rewrite_failed" | "invalid" | "unscored" | "not_better"
  problems: string[]
  rewrite: Rewrite | null
  /** One per answer model. Empty if the rewrite never got as far as a test. */
  outcomes: ModelOutcome[]
  best: BestResult | null
  costUsd: number
}

/** One row to rewrite. `current` is set when it's a prompt that was rewritten before and is being done again. */
export type GalleryJob = GalleryRow & {
  category: string
  current?: TakenPrompt & { score: number | null }
  /** Use this setting for the example instead of the next one in turn. */
  setting?: string
}

export type GallerySummary = { results: GalleryResult[]; notRun: string[]; spentUsd: number }

/**
 * Rewrites, tests and saves each row. A row only starts if everything already
 * spent on the job, everything still running and the most the row could cost
 * all fit in the budget, so the total can't go over it.
 */
export async function rewriteGallery(opts: {
  rows: GalleryJob[]
  /** Where in EXAMPLE_SETTINGS the first row starts, so a later run carries on from an earlier one. */
  settingOffset?: number
  budgetUsd: number
  /** Spent on the job by earlier runs. */
  alreadySpentUsd: number
  /** Each category's other prompts, by category name. Saved rewrites are added as the run goes. */
  taken?: Map<string, TakenPrompt[]>
  /** Example names from earlier runs. */
  usedNames?: string[]
  rewrite: (row: GalleryRow, category: string, brief: RewriteBrief) => Promise<RewriteAttempt>
  test: (prompt: PackTestPrompt, testCase: TestCaseInput, model: string) => Promise<CaseOutcome>
  /** Asked before saving a row that has a `current` version. False leaves that version in place. */
  keep?: (row: GalleryJob, best: BestResult) => boolean
  save: (row: GalleryRow, prompt: PackTestPrompt, best: BestResult) => Promise<void>
  onResult?: (result: GalleryResult, spentUsd: number) => void
}): Promise<GallerySummary> {
  const summary: GallerySummary = { results: [], notRun: [], spentUsd: 0 }
  const taken = new Map(opts.taken)
  const usedNames = [...(opts.usedNames ?? [])]
  let reserved = 0
  let stopped = false
  let saveError: unknown
  const running = new Set<Promise<void>>()

  const doOne = async (row: GalleryJob, setting: string): Promise<GalleryResult> => {
    // Everything else in the category. Its own earlier version isn't something to steer clear of.
    const others = (taken.get(row.category) ?? []).filter((p) => p !== row.current)
    let attempt = await opts.rewrite(row, row.category, { taken: others, setting, usedNames: [...usedNames] })
    let rewriteCost = attempt.costUsd
    // Checked against the names as they are now: another category may have taken one meanwhile.
    let problems = attempt.rewrite ? rewriteProblems(attempt.rewrite, { taken: others, usedNames }) : []
    for (let retry = 0; retry < REWRITE_RETRIES && attempt.rewrite && problems.length > 0; retry++) {
      attempt = await opts.rewrite(row, row.category, { taken: others, setting, usedNames: [...usedNames] })
      rewriteCost += attempt.costUsd
      problems = attempt.rewrite ? rewriteProblems(attempt.rewrite, { taken: others, usedNames }) : []
    }
    attempt = { ...attempt, costUsd: rewriteCost }
    const base = { row, setting, rewrite: attempt.rewrite, outcomes: [], best: null, costUsd: attempt.costUsd }
    if (!attempt.rewrite) return { ...base, status: "rewrite_failed", problems: [attempt.error ?? "no rewrite"] }
    if (problems.length > 0) return { ...base, status: "invalid", problems }
    // Taken straight away, before any waiting, so two categories can't pick the same name.
    usedNames.push(attempt.rewrite.exampleName.trim())

    const prompt = asTestPrompt(row.id, attempt.rewrite)
    const testCase = packTestCase(prompt)
    const outcomes = await Promise.all(
      ANSWER_MODELS.map(async (model) => ({ model, outcome: await opts.test(prompt, testCase, model) }))
    )
    const best = pickBest(outcomes)
    const costUsd = attempt.costUsd + outcomes.reduce((sum, { outcome }) => sum + outcome.costUsd, 0)
    const tested = { ...base, outcomes, best, costUsd }
    if (!best) {
      return { ...tested, status: "unscored", problems: outcomes.map(({ model, outcome }) => `${model}: ${outcome.error ?? "no answer to score"}`) }
    }
    if (row.current && opts.keep && !opts.keep(row, best)) {
      return { ...tested, status: "not_better", problems: [`scored ${best.score}; the version it has scored ${row.current.score}`] }
    }
    try {
      await opts.save(row, prompt, best)
    } catch (err) {
      // Work that can't be saved is wasted money, so don't buy more.
      stopped = true
      saveError = err
      return { ...tested, status: "unscored", problems: ["couldn't be saved"] }
    }
    taken.set(row.category, [...others, { title: prompt.title, description: prompt.purpose }])
    return { ...tested, status: "saved", problems: [] }
  }

  const groups = new Map<string, { row: GalleryJob; setting: string }[]>()
  opts.rows.forEach((row, i) => {
    const setting = row.setting ?? EXAMPLE_SETTINGS[(i + (opts.settingOffset ?? 0)) % EXAMPLE_SETTINGS.length]
    groups.set(row.category, [...(groups.get(row.category) ?? []), { row, setting }])
  })

  await forEachLimited([...groups.values()], CONCURRENT, async (group) => {
    for (const { row, setting } of group) {
      const most = maxGalleryPromptCostUsd(row, row.category)
      const fits = () => opts.alreadySpentUsd + summary.spentUsd + reserved + most <= opts.budgetUsd
      while (!stopped && !fits() && running.size > 0) await Promise.race(running)
      if (stopped || !fits()) {
        stopped = true
        summary.notRun.push(row.title)
        continue
      }
      reserved += most
      const work = doOne(row, setting).then((result) => {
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
    }
  })
  if (saveError) throw saveError
  return summary
}
