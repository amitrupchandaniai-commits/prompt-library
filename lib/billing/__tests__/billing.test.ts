import type Stripe from "stripe"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))
import { hasPackPrompt, priceFor, summarizeAccess } from "../access"
import { generateUnlockCode, hashUnlockCode, normalizeUnlockCode } from "../codes"
import { couponTerms, findProCredit, type CreditPurchase } from "../credit"
import { canCheckout, stripeLiveMode } from "../stripe"
import { readSubscription } from "../subscription"

const NOW = new Date("2026-12-16T12:00:00Z")
const daysFromNow = (days: number) => new Date(NOW.getTime() + days * 86_400_000)

describe("who can check out", () => {
  afterEach(() => vi.unstubAllEnvs())

  it.each([
    ["sk_test_x", false, { user: false, admin: true }],
    ["rk_test_x", false, { user: false, admin: true }],
    ["sk_live_x", true, { user: true, admin: true }],
    ["pk_live_x", null, { user: false, admin: false }],
    ["", null, { user: false, admin: false }],
  ])("%s", (key, live, allowed) => {
    vi.stubEnv("STRIPE_SECRET_KEY", key)
    expect(stripeLiveMode()).toBe(live)
    expect({ user: canCheckout(false), admin: canCheckout(true) }).toEqual(allowed)
  })
})

describe("pack credit toward Pro", () => {
  const purchase = (over: Partial<CreditPurchase>): CreditPurchase => ({
    id: "p1", pack_id: "a", amount_cents: 2900, status: "paid", credit_used_at: null, purchased_at: daysFromNow(-1).toISOString(), ...over,
  })

  it("covers purchases from the last 30 days only", () => {
    expect(findProCredit([purchase({ purchased_at: daysFromNow(-29.9).toISOString() })], NOW)?.cents).toBe(2900)
    expect(findProCredit([purchase({ purchased_at: daysFromNow(-30.1).toISOString() })], NOW)).toBeNull()
  })

  it("ignores refunded, disputed and already credited purchases", () => {
    expect(
      findProCredit(
        [purchase({ status: "refunded" }), purchase({ status: "disputed" }), purchase({ credit_used_at: NOW.toISOString() })],
        NOW
      )
    ).toBeNull()
  })

  it("is one pack's price, including a kit upgrade, not the total of every pack", () => {
    expect(
      findProCredit(
        [purchase({}), purchase({ id: "p2", amount_cents: 2000 }), purchase({ id: "p3", pack_id: "b", amount_cents: 2900 })],
        NOW
      )
    ).toEqual({ purchaseIds: ["p1", "p2"], cents: 4900 })
  })

  it("comes off in full on yearly and is spread on monthly", () => {
    expect(couponTerms(4900, "year")).toEqual({ amount_off: 4900, duration: "once" })
    expect(couponTerms(2900, "month")).toEqual({ amount_off: 967, duration: "repeating", duration_in_months: 3 })
    expect(couponTerms(4900, "month")).toEqual({ amount_off: 980, duration: "repeating", duration_in_months: 5 })
  })

  it.each([100, 1500, 2900, 3333, 4900, 9900])("never loses any of a %i cent credit on monthly", (cents) => {
    const terms = couponTerms(cents, "month")
    if (terms.duration !== "repeating") throw new Error("expected a repeating coupon")
    expect(terms.amount_off).toBeLessThanOrEqual(1000)
    expect(terms.amount_off * terms.duration_in_months).toBeGreaterThanOrEqual(cents)
  })
})

describe("what a subscription status means", () => {
  const seconds = (d: Date) => d.getTime() / 1000
  const sub = (over: object, start = -10, end = 20) =>
    ({
      id: "sub_1", status: "active", cancel_at: null, cancel_at_period_end: false,
      items: { data: [{ current_period_start: seconds(daysFromNow(start)), current_period_end: seconds(daysFromNow(end)), price: { recurring: { interval: "month" } } }] },
      ...over,
    }) as unknown as Stripe.Subscription

  it("keeps access for 3 extra days while it renews", () => {
    expect(readSubscription(sub({}), NOW).accessUntil).toEqual(daysFromNow(23))
  })

  it("ends exactly at the period end once cancelled", () => {
    const state = readSubscription(sub({ cancel_at_period_end: true }), NOW)
    expect([state.accessUntil, state.cancelsAt]).toEqual([daysFromNow(20), daysFromNow(20)])
    expect(readSubscription(sub({ cancel_at: seconds(daysFromNow(20)) }), NOW).accessUntil).toEqual(daysFromNow(20))
  })

  it("gives 7 days from the failed renewal, not the whole unpaid period", () => {
    expect(readSubscription(sub({ status: "past_due" }, -1, 29), NOW).accessUntil).toEqual(daysFromNow(6))
  })

  it.each(["canceled", "unpaid", "paused", "incomplete", "incomplete_expired"])("%s has no access", (status) => {
    expect(readSubscription(sub({ status }), NOW).accessUntil).toEqual(NOW)
  })
})

describe("unlock codes", () => {
  it("are unique, readable and survive retyping", () => {
    const codes = Array.from({ length: 500 }, generateUnlockCode)
    expect(new Set(codes).size).toBe(500)
    for (const code of codes) {
      expect(code).toMatch(/^([0-9A-HJKMNP-TV-Z]{4}-){3}[0-9A-HJKMNP-TV-Z]{4}$/)
      expect(hashUnlockCode(normalizeUnlockCode(` ${code.toLowerCase().replace(/-/g, " ")} `)!)).toBe(hashUnlockCode(code))
    }
  })

  it("forgive look-alikes and reject anything else", () => {
    expect(normalizeUnlockCode("oOiIlL00-11112222")).toBe("0011110011112222")
    expect(normalizeUnlockCode("1234")).toBeNull()
    expect(normalizeUnlockCode("UUUU-UUUU-UUUU-UUUU")).toBeNull()
  })
})

describe("access and prices", () => {
  const pack = { core_price_cents: 2900, kit_price_cents: 4900 as number | null }

  it("ignores expired entitlements and keeps the best edition", () => {
    const access = summarizeAccess(
      [
        { pack_id: null, edition: "kit", expires_at: daysFromNow(-1).toISOString() },
        { pack_id: "a", edition: "kit", expires_at: null },
        { pack_id: "a", edition: "core", expires_at: null },
      ],
      NOW
    )
    expect(access.isPro).toBe(false)
    expect(access.owned.get("a")).toBe("kit")
  })

  it("charges core owners only the difference, and never sells the same thing twice", () => {
    expect([priceFor(pack, "core", undefined), priceFor(pack, "kit", undefined)]).toEqual([2900, 4900])
    expect([priceFor(pack, "core", "core"), priceFor(pack, "kit", "core")]).toEqual([null, 2000])
    expect([priceFor(pack, "core", "kit"), priceFor(pack, "kit", "kit")]).toEqual([null, null])
    expect(priceFor({ ...pack, kit_price_cents: null }, "kit", undefined)).toBeNull()
  })
})

it("knows which pack prompts a user has, not just which the admin can preview", () => {
  const core = { section: "core", is_free_sample: false }
  const kit = { section: "kit", is_free_sample: false }
  const free = { section: "core", is_free_sample: true }
  const has = (owned: "core" | "kit" | undefined, isPro: boolean, isPublished: boolean) =>
    [core, kit, free].map((p) => hasPackPrompt(p, { owned, isPro, isPublished }))
  expect(has(undefined, false, false)).toEqual([false, false, false])
  expect(has(undefined, true, false)).toEqual([false, false, false])
  expect(has(undefined, false, true)).toEqual([false, false, true])
  expect(has(undefined, true, true)).toEqual([true, true, true])
  expect(has("core", false, false)).toEqual([true, false, true])
  expect(has("kit", false, false)).toEqual([true, true, true])
})
