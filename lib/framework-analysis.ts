import * as z from "zod"
import { FRAMEWORK_IDS, FRAMEWORKS, FRAMEWORK_LIST, type FrameworkId } from "@/lib/frameworks"

const partKeyHint = FRAMEWORK_LIST.map((f) => `${f.id}: ${f.parts.map((p) => p.key).join(", ")}`).join("; ")

/** What the Prompt Improver model returns about frameworks. Part keys are checked in normalizeAnalysis. */
export const FrameworkAnalysisSchema = z.object({
  bestFit: z.enum(FRAMEWORK_IDS).describe("The framework this prompt fits best"),
  reason: z.string().describe("One sentence on why it fits best"),
  presentParts: z
    .array(
      z.object({
        part: z.string().describe(`Part key of the bestFit framework. Keys — ${partKeyHint}`),
        text: z.string().describe("What the original prompt says for this part"),
      })
    )
    .describe("Parts of the bestFit framework the ORIGINAL prompt already covers"),
  missingParts: z
    .array(
      z.object({
        part: z.string().describe("Part key of the bestFit framework"),
        suggestion: z.string().describe("A suggested fill, ready to paste into the prompt"),
      })
    )
    .describe("Parts of the bestFit framework the ORIGINAL prompt does not cover"),
})

export type FrameworkAnalysis = {
  framework: FrameworkId
  reason: string
  presentParts: Record<string, string>
  missingParts: { key: string; label: string; suggestion: string }[]
}

/**
 * Turns the model's answer into exactly one entry per part of the framework:
 * unknown keys are dropped, a part listed as both counts as present, and a
 * part the model forgot is reported as missing with no suggestion.
 */
export function normalizeAnalysis(raw: z.infer<typeof FrameworkAnalysisSchema>): FrameworkAnalysis {
  const { parts } = FRAMEWORKS[raw.bestFit]
  const find = <T extends { part: string }>(items: T[], key: string) =>
    items.find((item) => item.part.trim().toLowerCase().replace(/[\s-]+/g, "_") === key)

  const presentParts: Record<string, string> = {}
  const missingParts: FrameworkAnalysis["missingParts"] = []
  for (const { key, label } of parts) {
    const text = find(raw.presentParts, key)?.text.trim()
    if (text) presentParts[key] = text
    else missingParts.push({ key, label, suggestion: find(raw.missingParts, key)?.suggestion.trim() ?? "" })
  }
  return { framework: raw.bestFit, reason: raw.reason, presentParts, missingParts }
}

/** Appends the suggestions the user accepted to the improved prompt, as labelled sections. */
export function applySuggestions(
  improvedPrompt: string,
  analysis: FrameworkAnalysis,
  acceptedKeys: ReadonlySet<string>
): { promptText: string; parts: Record<string, string> } {
  const accepted = analysis.missingParts.filter((p) => acceptedKeys.has(p.key) && p.suggestion)
  return {
    promptText: [improvedPrompt, ...accepted.map((p) => `${p.label.toUpperCase()}:\n${p.suggestion}`)].join("\n\n"),
    parts: {
      ...analysis.presentParts,
      ...Object.fromEntries(accepted.map((p) => [p.key, p.suggestion])),
    },
  }
}
