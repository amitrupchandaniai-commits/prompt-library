import { estimateCostUsd } from "@/lib/ai/pricing"

/**
 * Deliberately high token guess. Claude averages a bit over 3 characters per
 * token in English but far fewer in Arabic and similar scripts; counting UTF-8
 * bytes covers both, so the "maximum cost" shown really is an upper limit.
 */
export function upperBoundTokens(text: string): number {
  return Math.ceil(new TextEncoder().encode(text).length / 2.5)
}

/**
 * The most one call can cost, shown before it's made (docs/AI_COST_CONTROL.md §3).
 * Output assumes the full maxTokens budget is used, so the real cost is usually lower.
 */
export function estimateMaxCostUsd(model: string, promptText: string, maxTokens: number): number {
  return estimateCostUsd(model, upperBoundTokens(promptText), maxTokens)
}
