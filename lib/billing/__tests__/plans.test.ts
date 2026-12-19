import { describe, expect, it } from "vitest"
import { formatUsd, PRO_PRICES, yearlyDeal } from "@/lib/billing/plans"

describe("Pro prices", () => {
  it("keeps monthly at $12 and yearly at $99", () => {
    expect(PRO_PRICES.month).toEqual({ cents: 1200, label: "$12 a month" })
    expect(PRO_PRICES.year).toEqual({ cents: 9900, label: "$99 a year" })
  })

  it("shows yearly as $8.25 a month, 31% less than paying monthly", () => {
    const deal = yearlyDeal()
    expect(formatUsd(deal.perMonthCents)).toBe("$8.25")
    expect(deal.savingPercent).toBe(31)
  })

  it("works the figures out from the prices, so they can't drift apart", () => {
    expect(yearlyDeal({ month: { cents: 1000 }, year: { cents: 9000 } })).toEqual({
      perMonthCents: 750,
      savingPercent: 25,
    })
  })
})
