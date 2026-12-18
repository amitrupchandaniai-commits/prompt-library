import { beforeEach, describe, expect, it, vi } from "vitest"

const state = vi.hoisted(() => ({
  user: { id: "u", email: "a@example.com", app_metadata: {} as Record<string, unknown> },
  billing: {} as Record<string, unknown>,
  pack: null as object | null,
  openSessions: [] as object[],
  rpc: vi.fn(),
  stripe: {
    customers: { create: vi.fn() },
    coupons: { create: vi.fn() },
    checkout: { sessions: { list: vi.fn(), expire: vi.fn(), create: vi.fn() } },
  },
}))

vi.mock("server-only", () => ({}))
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT ${url}`)
  },
}))
vi.mock("next/cache", () => ({ revalidatePath: () => {} }))
vi.mock("@/lib/dal", () => ({ requireSession: async () => state.user }))
vi.mock("@/lib/audit", () => ({ logAuditEvent: async () => {} }))
vi.mock("@/lib/queries/billing", () => ({ getBilling: async () => state.billing }))
vi.mock("@/lib/supabase/server", () => {
  const query = { select: () => query, eq: () => query, maybeSingle: async () => ({ data: state.pack, error: null }) }
  return { createClient: async () => ({ from: () => query }) }
})
vi.mock("@/lib/supabase/service", () => {
  const query = {
    select: () => query,
    eq: () => query,
    maybeSingle: async () => ({ data: { stripe_customer_id: "cus_1" }, error: null }),
  }
  return { createServiceClient: () => ({ from: () => query, rpc: state.rpc }) }
})
vi.mock("@/lib/billing/stripe", async (original) => ({
  ...(await original<typeof import("@/lib/billing/stripe")>()),
  getStripe: () => state.stripe,
}))

import { buyPack, redeemCode, startPro } from "../billing-actions"

const form = (fields: Record<string, string>) => {
  const data = new FormData()
  for (const [key, value] of Object.entries(fields)) data.set(key, value)
  return data
}
const sessions = state.stripe.checkout.sessions

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_x")
  vi.stubEnv("STRIPE_PRICE_PRO_MONTHLY", "price_month")
  vi.stubEnv("STRIPE_PRICE_PRO_YEARLY", "price_year")
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://example.com")
  state.user.app_metadata = {}
  state.billing = { canBuy: true, owned: new Map(), subscription: null, credit: null }
  state.pack = { id: "pack1", name: "Made-up Pack", core_price_cents: 2900, kit_price_cents: 4900 }
  sessions.list.mockResolvedValue({ data: [] })
  sessions.create.mockResolvedValue({ id: "cs_1", url: "https://checkout.stripe.com/x" })
  state.stripe.coupons.create.mockResolvedValue({ id: "coupon_1" })
})

describe("buyPack", () => {
  it("opens Checkout with the price from the database", async () => {
    await expect(buyPack(undefined, form({ slug: "one", edition: "kit", price: "1" }))).rejects.toThrow(
      "REDIRECT https://checkout.stripe.com/x"
    )
    const params = sessions.create.mock.calls[0][0]
    expect(params).toMatchObject({
      mode: "payment",
      customer: "cus_1",
      metadata: { user_id: "u", pack_id: "pack1", edition: "kit" },
      success_url: "https://example.com/packs/one?checkout=success",
    })
    expect(params.line_items[0].price_data.unit_amount).toBe(4900)
    expect(params.custom_text.submit.message).toContain("(https://example.com/terms)")
    expect(params.custom_text.submit.message).toContain("(https://example.com/refunds)")
  })

  it("refuses anyone who isn't allowed to pay, the demo account, and owners", async () => {
    state.billing.canBuy = false
    expect((await buyPack(undefined, form({ slug: "one", edition: "core" })))?.error).toMatch(/isn't open yet/)
    state.billing = { ...state.billing, canBuy: true, owned: new Map([["pack1", "core"]]) }
    expect((await buyPack(undefined, form({ slug: "one", edition: "core" })))?.error).toMatch(/already own/)
    state.user.app_metadata = { is_demo: true }
    expect((await buyPack(undefined, form({ slug: "one", edition: "core" })))?.error).toMatch(/demo account/)
    expect(sessions.create).not.toHaveBeenCalled()
  })

  it("closes an earlier unpaid page for the same pack only", async () => {
    sessions.list.mockResolvedValue({
      data: [{ id: "cs_old", metadata: { item: "pack:pack1" } }, { id: "cs_other", metadata: { item: "pro" } }],
    })
    await expect(buyPack(undefined, form({ slug: "one", edition: "core" }))).rejects.toThrow("REDIRECT")
    expect(sessions.expire.mock.calls).toEqual([["cs_old"]])
  })
})

describe("startPro", () => {
  it("uses the right price, with no coupon by default", async () => {
    await expect(startPro(undefined, form({ interval: "month" }))).rejects.toThrow("REDIRECT")
    const params = sessions.create.mock.calls[0][0]
    expect(params).toMatchObject({
      mode: "subscription",
      line_items: [{ price: "price_month", quantity: 1 }],
      subscription_data: { metadata: { user_id: "u" } },
    })
    expect(params).not.toHaveProperty("discounts")
    expect(state.stripe.coupons.create).not.toHaveBeenCalled()
  })

  it("gives a recent pack buyer a single-use coupon", async () => {
    state.billing.credit = { purchaseIds: ["p1", "p2"], cents: 4900 }
    await expect(startPro(undefined, form({ interval: "year" }))).rejects.toThrow("REDIRECT")
    expect(state.stripe.coupons.create.mock.calls[0][0]).toMatchObject({
      amount_off: 4900, currency: "usd", duration: "once", max_redemptions: 1,
    })
    expect(sessions.create.mock.calls[0][0]).toMatchObject({
      discounts: [{ coupon: "coupon_1" }],
      metadata: { credit_purchase_ids: "p1,p2" },
    })
  })

  it("won't start a second subscription or a test one for a non-admin", async () => {
    state.billing.subscription = { status: "active" }
    expect((await startPro(undefined, form({ interval: "month" })))?.error).toMatch(/already have a Pro/)
    state.billing = { ...state.billing, subscription: null, canBuy: false }
    expect((await startPro(undefined, form({ interval: "month" })))?.error).toMatch(/isn't open yet/)
    expect(sessions.create).not.toHaveBeenCalled()
  })
})

describe("redeemCode", () => {
  const code = "7K2M-Q9XD-41TV-HB8N"

  it("sends only a hash to the database and opens the pack", async () => {
    state.rpc.mockResolvedValue({ data: { status: "redeemed", slug: "one" }, error: null })
    await expect(redeemCode(undefined, form({ code }))).rejects.toThrow("REDIRECT /packs/one?redeemed=1")
    const [name, args] = state.rpc.mock.calls[0]
    expect(name).toBe("redeem_unlock_code")
    expect(args).toEqual({ p_user_id: "u", p_code_hash: expect.stringMatching(/^[0-9a-f]{64}$/) })
  })

  it("explains used, mistyped and already-owned codes, and refuses the demo account", async () => {
    expect((await redeemCode(undefined, form({ code: "nope" })))?.error).toMatch(/isn't valid/)
    expect(state.rpc).not.toHaveBeenCalled()
    state.rpc.mockResolvedValue({ data: { status: "invalid" }, error: null })
    expect((await redeemCode(undefined, form({ code })))?.error).toMatch(/already been used/)
    state.rpc.mockResolvedValue({ data: { status: "already_owned", slug: "one" }, error: null })
    expect((await redeemCode(undefined, form({ code })))?.error).toMatch(/hasn't been used/)
    state.rpc.mockClear()
    state.user.app_metadata = { is_demo: true }
    expect((await redeemCode(undefined, form({ code })))?.error).toMatch(/demo account/)
    expect(state.rpc).not.toHaveBeenCalled()
  })
})
