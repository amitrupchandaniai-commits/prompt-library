/** Safe to import in the browser: display prices and shared types only. */
export const PRO_PRICES = {
  month: { cents: 1200, label: "$12 a month" },
  year: { cents: 9900, label: "$99 a year" },
} as const

export type BillingInterval = keyof typeof PRO_PRICES
export type Edition = "core" | "kit"

export const EDITION_LABELS: Record<Edition, string> = { core: "Core pack", kit: "With workflow kits" }

export function formatUsd(cents: number): string {
  return cents % 100 === 0 ? `$${cents / 100}` : `$${(cents / 100).toFixed(2)}`
}
