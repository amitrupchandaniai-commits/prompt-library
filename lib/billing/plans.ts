/** Safe to import in the browser: display prices and shared types only. */
export const PRO_PRICES = {
  month: { cents: 1200, label: "$12 a month" },
  year: { cents: 9900, label: "$99 a year" },
} as const

export type BillingInterval = keyof typeof PRO_PRICES

/** What the yearly plan works out to per month, and how much less that is than paying monthly. */
export function yearlyDeal(prices: { month: { cents: number }; year: { cents: number } } = PRO_PRICES) {
  return {
    perMonthCents: Math.round(prices.year.cents / 12),
    savingPercent: Math.round((1 - prices.year.cents / (prices.month.cents * 12)) * 100),
  }
}
export type Edition = "core" | "kit"

export const EDITION_LABELS: Record<Edition, string> = { core: "Core pack", kit: "With workflow kits" }

export function formatUsd(cents: number): string {
  return cents % 100 === 0 ? `$${cents / 100}` : `$${(cents / 100).toFixed(2)}`
}
