import * as z from "zod"

export const MAX_TEST_CASES = 10

/** Models a prompt test can run against. Every entry needs a rate in lib/ai/pricing.ts. */
export const TEST_MODELS = [
  { provider: "anthropic", model: "claude-haiku-5-5", label: "Claude Haiku 5.5" },
  { provider: "anthropic", model: "claude-sonnet-5-5", label: "Claude Sonnet 5.5" },
  { provider: "anthropic", model: "claude-opus-5-5", label: "Claude Opus 5.5" },
] as const

export type TestModelId = (typeof TEST_MODELS)[number]["model"]
export const DEFAULT_TEST_MODEL: TestModelId = "claude-sonnet-5-5"

/** One fixed grader for every run, so scores stay comparable across tested models. */
export const GRADER_MODEL = "claude-sonnet-5-5"

export function findTestModel(model: string) {
  return TEST_MODELS.find((m) => m.model === model)
}

const CriteriaSchema = z.array(z.string().trim().min(1).max(500)).max(20, "Use at most 20 lines per list").default([])

export const TestCaseSchema = z
  .object({
    name: z.string().trim().min(1, "Give the test case a name").max(120),
    inputValues: z.record(z.string().max(100), z.string().max(8000, "Inputs can be up to 8,000 characters")).default({}),
    inputText: z.string().trim().max(8000, "Inputs can be up to 8,000 characters").default(""),
    expectedPoints: CriteriaSchema,
    bannedContent: CriteriaSchema,
    formatRules: CriteriaSchema,
  })
  .refine((c) => c.expectedPoints.length + c.bannedContent.length + c.formatRules.length > 0, {
    message: "Add at least one expected point, banned item or format rule",
  })

export type TestCaseInput = z.infer<typeof TestCaseSchema>

export const GradeSchema = z.object({
  reason: z.string().describe("One or two short sentences naming what was met and what was missed"),
  score: z.number().int().min(0).max(10).describe("Overall score, a whole number from 0 to 10"),
})

export type Grade = z.infer<typeof GradeSchema>

/** One criterion per line, blank lines ignored. */
export function splitLines(text: string): string[] {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
}
