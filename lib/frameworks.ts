import * as z from "zod"

/**
 * Prompt framework templates. Single source for the ids (must match the CHECK
 * on prompts.framework, migration 0021), the labelled parts, and their order.
 */
export const FRAMEWORK_IDS = ["co-star", "risen", "rtf", "crispe"] as const
export type FrameworkId = (typeof FRAMEWORK_IDS)[number]

export type FrameworkPart = { key: string; label: string; placeholder: string }
export type Framework = {
  id: FrameworkId
  name: string
  summary: string
  /** The one part a prompt can't be built without. */
  requiredPart: string
  parts: FrameworkPart[]
}

export const FRAMEWORKS: Record<FrameworkId, Framework> = {
  "co-star": {
    id: "co-star",
    name: "CO-STAR",
    summary: "Best for writing aimed at a specific reader, where style and tone matter.",
    requiredPart: "objective",
    parts: [
      { key: "context", label: "Context", placeholder: "Background the AI needs to know" },
      { key: "objective", label: "Objective", placeholder: "The task you want done" },
      { key: "style", label: "Style", placeholder: "e.g. Like a product reviewer, short sentences" },
      { key: "tone", label: "Tone", placeholder: "e.g. Friendly, confident" },
      { key: "audience", label: "Audience", placeholder: "Who will read the answer?" },
      { key: "response", label: "Response", placeholder: "Format of the answer, e.g. a 5-row table" },
    ],
  },
  risen: {
    id: "risen",
    name: "RISEN",
    summary: "Best for multi-step work with a clear goal and limits.",
    requiredPart: "instructions",
    parts: [
      { key: "role", label: "Role", placeholder: "e.g. Senior data analyst" },
      { key: "instructions", label: "Instructions", placeholder: "The main task" },
      { key: "steps", label: "Steps", placeholder: "The steps to follow, in order" },
      { key: "end_goal", label: "End goal", placeholder: "What the result should achieve" },
      { key: "narrowing", label: "Narrowing", placeholder: "Limits, e.g. under 300 words, no jargon" },
    ],
  },
  rtf: {
    id: "rtf",
    name: "RTF",
    summary: "Best for short, simple tasks.",
    requiredPart: "task",
    parts: [
      { key: "role", label: "Role", placeholder: "e.g. Customer support agent" },
      { key: "task", label: "Task", placeholder: "What to do" },
      { key: "format", label: "Format", placeholder: "How the answer should look" },
    ],
  },
  crispe: {
    id: "crispe",
    name: "CRISPE",
    summary: "Best for exploring ideas or getting several options in a set personality.",
    requiredPart: "statement",
    parts: [
      { key: "capacity_role", label: "Capacity and role", placeholder: "e.g. Expert in UAE e-commerce" },
      { key: "insight", label: "Insight", placeholder: "Background and context behind the request" },
      { key: "statement", label: "Statement", placeholder: "What you are asking for" },
      { key: "personality", label: "Personality", placeholder: "Style or manner of the answer" },
      { key: "experiment", label: "Experiment", placeholder: "e.g. Give 3 different versions" },
    ],
  },
}

export const FRAMEWORK_LIST: Framework[] = FRAMEWORK_IDS.map((id) => FRAMEWORKS[id])

export const MAX_PART_LENGTH = 4000

export function isFrameworkId(value: unknown): value is FrameworkId {
  return typeof value === "string" && (FRAMEWORK_IDS as readonly string[]).includes(value)
}

/** Keeps only this framework's parts, trimmed and non-empty, in framework order. */
export function cleanParts(framework: FrameworkId, raw: unknown): Record<string, string> {
  const source = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {}
  const parts: Record<string, string> = {}
  for (const { key } of FRAMEWORKS[framework].parts) {
    const value = source[key]
    if (typeof value === "string" && value.trim()) parts[key] = value.trim()
  }
  return parts
}

export const FrameworkSelectionSchema = z
  .object({
    framework: z.enum(FRAMEWORK_IDS),
    parts: z.record(z.string(), z.string().max(MAX_PART_LENGTH, `Each part can be up to ${MAX_PART_LENGTH} characters`)),
  })
  .transform(({ framework, parts }) => ({ framework, parts: cleanParts(framework, parts) }))

export type FrameworkSelection = z.infer<typeof FrameworkSelectionSchema>

/** Form field name for a part input; prefixed so it can't clash with other fields (e.g. "role"). */
export function partFieldName(key: string): string {
  return `frameworkPart_${key}`
}

/**
 * Reads the framework picker from a submitted form. `null` means no framework
 * was chosen; `error` is set when a part is too long.
 */
export function readFrameworkForm(formData: FormData): { selection: FrameworkSelection | null; error?: string } {
  const framework = formData.get("framework")
  if (!isFrameworkId(framework)) return { selection: null }

  const parts: Record<string, string> = {}
  for (const { key } of FRAMEWORKS[framework].parts) {
    const value = formData.get(partFieldName(key))
    if (typeof value === "string") parts[key] = value
  }
  const parsed = FrameworkSelectionSchema.safeParse({ framework, parts })
  if (!parsed.success) return { selection: null, error: parsed.error.issues[0]?.message ?? "Invalid framework" }
  return { selection: parsed.data }
}
