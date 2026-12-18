import Stripe from "stripe"
import type { PGlite } from "@electric-sql/pglite"
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { createTestDb } from "@/supabase/__tests__/test-db"

// Real signature checks and the real database functions (in memory). Only
// Stripe's answers are made up.
const SECRET = "whsec_test"
const ADMIN = "00000000-0000-4000-8000-000000000001"
const USER = "00000000-0000-4000-8000-000000000002"
const PACK = "00000000-0000-4000-8000-0000000000a1"

const state = vi.hoisted(() => ({ db: undefined as unknown, failRpc: false }))
vi.mock("server-only", () => ({}))
vi.mock("@/lib/supabase/proxy", () => ({ updateSession: vi.fn() }))
// Just enough of the Supabase client for the webhook, run as SQL.
vi.mock("@/lib/supabase/service", () => ({
  createServiceClient: () => {
    const query = async (sql: string, params: unknown[]) => {
      try {
        return { data: (await (state.db as PGlite).query(sql, params)).rows as Record<string, unknown>[], error: null }
      } catch (error) {
        return { data: null, error: String(error) }
      }
    }
    return {
      rpc: async (name: string, args: Record<string, unknown>) =>
        state.failRpc
          ? { data: null, error: "down" }
          : query(
              `select ${name}(${Object.keys(args).map((key, i) => `${key} => $${i + 1}`).join(", ")})`,
              Object.values(args)
            ),
      from: (table: string) => ({
        select: (columns: string) => ({
          eq: (column: string, value: unknown) => ({
            maybeSingle: async () => {
              const { data, error } = await query(`select ${columns} from ${table} where ${column} = $1`, [value])
              return { data: data?.[0] ?? null, error }
            },
          }),
        }),
        upsert: (row: Record<string, unknown>) =>
          query(`insert into ${table} (id, type) values ($1, $2) on conflict do nothing`, [row.id, row.type]),
        update: (row: Record<string, unknown>) => ({
          in: (_: string, ids: string[]) => ({
            eq: (__: string, userId: string) => ({
              is: () =>
                query(
                  `update ${table} set credit_used_at = $1, credit_subscription_id = $2 where id = any($3::uuid[]) and user_id = $4 and credit_used_at is null`,
                  [row.credit_used_at, row.credit_subscription_id, ids, userId]
                ),
            }),
          }),
        }),
      }),
    }
  },
}))

import { POST } from "../route"

let db: PGlite
const stripe = new Stripe("sk_test_x")
const retrieved = { session: {} as object, subscription: {} as object, dispute: {} as object, invoicePayments: [] as object[] }
let cancelSubscription: { mock: { calls: unknown[][] } }
let eventNumber = 0

async function send(type: string, object: object, over: { livemode?: boolean; secret?: string; id?: string } = {}) {
  const payload = JSON.stringify({
    id: over.id ?? `evt_${++eventNumber}`, object: "event", type, livemode: over.livemode ?? false, data: { object },
  })
  const signature = stripe.webhooks.generateTestHeaderString({ payload, secret: over.secret ?? SECRET })
  return POST(new Request("http://localhost/api/stripe/webhook", { method: "POST", body: payload, headers: { "stripe-signature": signature } }))
}

const packSession = (userId = ADMIN, over: object = {}) => ({
  id: "cs_1", mode: "payment", payment_status: "paid", amount_total: 2900, currency: "usd",
  metadata: { user_id: userId, pack_id: PACK, edition: "core" },
  payment_intent: { id: "pi_1", latest_charge: { id: "ch_1", refunded: false } },
  ...over,
})
const day = 86_400
const subscription = (status: string, userId = ADMIN) => ({
  id: "sub_1", status, livemode: false, customer: "cus_1", cancel_at: null, cancel_at_period_end: false, metadata: { user_id: userId },
  items: { data: [{ current_period_start: Date.now() / 1000 - day, current_period_end: Date.now() / 1000 + 29 * day, price: { recurring: { interval: "month" } } }] },
})
const active = async () =>
  (await db.query<{ source: string }>("select source from entitlements where expires_at is null or expires_at > now() order by source")).rows.map((r) => r.source)

beforeAll(async () => {
  db = state.db = await createTestDb()
  await db.query("insert into auth.users (id, email) values ($1, 'a@example.com'), ($2, 'b@example.com')", [ADMIN, USER])
  await db.exec("alter table profiles disable trigger user")
  await db.query("update profiles set is_admin = true where id = $1", [ADMIN])
  await db.query("insert into packs (id, slug, name, is_published) values ($1, 'one', 'One', true)", [PACK])
}, 60_000)
afterAll(() => db?.close())

beforeEach(async () => {
  vi.restoreAllMocks()
  vi.spyOn(console, "error").mockImplementation(() => {})
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_x")
  vi.stubEnv("STRIPE_WEBHOOK_SECRET", SECRET)
  state.failRpc = false
  const proto = <T extends object>(resource: T) => Object.getPrototypeOf(resource)
  vi.spyOn(proto(stripe.checkout.sessions), "retrieve").mockImplementation(async () => retrieved.session)
  vi.spyOn(proto(stripe.subscriptions), "retrieve").mockImplementation(async () => retrieved.subscription)
  vi.spyOn(proto(stripe.disputes), "retrieve").mockImplementation(async () => retrieved.dispute)
  retrieved.invoicePayments = []
  vi.spyOn(proto(stripe.invoicePayments), "list").mockImplementation(async () => ({ data: retrieved.invoicePayments }))
  vi.spyOn(proto(stripe.invoices), "retrieve").mockImplementation(async () => ({
    id: "in_1",
    parent: { subscription_details: { subscription: "sub_1" } },
  }))
  cancelSubscription = vi.spyOn(proto(stripe.subscriptions), "cancel").mockImplementation(async () => {
    retrieved.subscription = { ...retrieved.subscription, status: "canceled" }
    return retrieved.subscription
  })
  await db.exec("truncate entitlements, pack_purchases, subscriptions, stripe_events cascade")
})

describe("Stripe webhook", () => {
  it("rejects a bad signature", async () => {
    retrieved.session = packSession()
    expect((await send("checkout.session.completed", { id: "cs_1" }, { secret: "whsec_wrong" })).status).toBe(400)
    expect(await active()).toEqual([])
  })

  it("does nothing until it's configured", async () => {
    vi.stubEnv("STRIPE_WEBHOOK_SECRET", "")
    expect((await send("checkout.session.completed", { id: "cs_1" })).status).toBe(503)
  })

  it("unlocks a pack once, even if the event arrives twice", async () => {
    retrieved.session = packSession()
    expect((await send("checkout.session.completed", { id: "cs_1" }, { id: "evt_same" })).status).toBe(200)
    await send("checkout.session.completed", { id: "cs_1" }, { id: "evt_same" })
    await send("checkout.session.completed", { id: "cs_1" })
    expect(await active()).toEqual(["purchase"])
  })

  it("ignores test payments from anyone but the admin", async () => {
    retrieved.session = packSession(USER)
    expect((await send("checkout.session.completed", { id: "cs_1" })).status).toBe(200)
    retrieved.subscription = subscription("active", USER)
    await send("customer.subscription.created", { id: "sub_1" })
    expect(await active()).toEqual([])
  })

  it("ignores test events once live keys are in place", async () => {
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_live_x")
    retrieved.session = packSession()
    expect((await send("checkout.session.completed", { id: "cs_1" })).status).toBe(200)
    expect(await active()).toEqual([])
  })

  it("waits for slow payments and skips checkouts from elsewhere", async () => {
    retrieved.session = packSession(ADMIN, { payment_status: "unpaid" })
    await send("checkout.session.completed", { id: "cs_1" })
    retrieved.session = packSession(ADMIN, { metadata: {} })
    await send("checkout.session.completed", { id: "cs_1" })
    expect(await active()).toEqual([])
    retrieved.session = packSession()
    await send("checkout.session.async_payment_succeeded", { id: "cs_1" })
    expect(await active()).toEqual(["purchase"])
  })

  it("starts Pro, uses up the pack credit, and ends Pro when it's cancelled", async () => {
    retrieved.session = packSession()
    await send("checkout.session.completed", { id: "cs_1" })
    const { rows } = await db.query<{ id: string }>("select id from pack_purchases")

    retrieved.subscription = subscription("active")
    retrieved.session = {
      id: "cs_2", mode: "subscription", payment_status: "paid", subscription: "sub_1",
      metadata: { user_id: ADMIN, credit_purchase_ids: rows[0].id },
    }
    await send("checkout.session.completed", { id: "cs_2" })
    expect(await active()).toEqual(["purchase", "subscription"])
    expect((await db.query("select credit_subscription_id from pack_purchases")).rows).toEqual([{ credit_subscription_id: "sub_1" }])

    retrieved.subscription = subscription("canceled")
    await send("customer.subscription.deleted", { id: "sub_1" })
    expect(await active()).toEqual(["purchase"])
  })

  it("uses Stripe's current state, so a late 'updated' event can't revive a cancelled plan", async () => {
    retrieved.subscription = subscription("canceled")
    await send("customer.subscription.deleted", { id: "sub_1" })
    await send("customer.subscription.updated", { id: "sub_1", status: "active" })
    expect(await active()).toEqual([])
  })

  it("ends access on a full refund, not a partial one", async () => {
    retrieved.session = packSession()
    await send("checkout.session.completed", { id: "cs_1" })
    await send("charge.refunded", { id: "ch_1", refunded: false, payment_intent: "pi_1" })
    expect(await active()).toEqual(["purchase"])
    await send("charge.refunded", { id: "ch_1", refunded: true, payment_intent: "pi_1" })
    expect(await active()).toEqual([])
  })

  it("ends Pro at once when a Pro payment is refunded in full, and only then", async () => {
    retrieved.subscription = subscription("active")
    await send("customer.subscription.created", { id: "sub_1" })
    retrieved.invoicePayments = [{ invoice: "in_1" }]

    await send("charge.refunded", { id: "ch_2", refunded: false, payment_intent: "pi_2" })
    expect(await active()).toEqual(["subscription"])
    expect(cancelSubscription.mock.calls).toHaveLength(0)

    await send("charge.refunded", { id: "ch_2", refunded: true, payment_intent: "pi_2" })
    expect(cancelSubscription.mock.calls).toEqual([["sub_1"]])
    expect(await active()).toEqual([])

    // A second refund event for a subscription that's already over doesn't cancel again.
    await send("charge.refunded", { id: "ch_2", refunded: true, payment_intent: "pi_2" })
    expect(cancelSubscription.mock.calls).toHaveLength(1)
  })

  it("leaves Pro alone when a pack is refunded", async () => {
    retrieved.subscription = subscription("active")
    await send("customer.subscription.created", { id: "sub_1" })
    retrieved.session = packSession()
    await send("checkout.session.completed", { id: "cs_1" })
    await send("charge.refunded", { id: "ch_1", refunded: true, payment_intent: "pi_1" })
    expect(await active()).toEqual(["subscription"])
    expect(cancelSubscription.mock.calls).toHaveLength(0)
  })

  it("handles a refund that arrives before the purchase", async () => {
    await send("charge.refunded", { id: "ch_1", refunded: true, payment_intent: "pi_1" })
    retrieved.session = packSession(ADMIN, { payment_intent: { id: "pi_1", latest_charge: { id: "ch_1", refunded: true } } })
    await send("checkout.session.completed", { id: "cs_1" })
    expect(await active()).toEqual([])
  })

  it("suspends access during a dispute, but not for an inquiry, and restores it when won", async () => {
    retrieved.session = packSession()
    await send("checkout.session.completed", { id: "cs_1" })
    const dispute = async (status: string, type = "charge.dispute.created") => {
      retrieved.dispute = { id: "dp_1", status, payment_intent: "pi_1" }
      await send(type, { id: "dp_1" })
      return active()
    }
    expect(await dispute("warning_needs_response")).toEqual(["purchase"])
    expect(await dispute("needs_response")).toEqual([])
    expect(await dispute("won", "charge.dispute.closed")).toEqual(["purchase"])
    expect(await dispute("lost", "charge.dispute.closed")).toEqual([])
  })

  it("answers 500 when saving fails, then works when Stripe retries", async () => {
    retrieved.session = packSession()
    state.failRpc = true
    expect((await send("checkout.session.completed", { id: "cs_1" }, { id: "evt_retry" })).status).toBe(500)
    state.failRpc = false
    expect((await send("checkout.session.completed", { id: "cs_1" }, { id: "evt_retry" })).status).toBe(200)
    expect(await active()).toEqual(["purchase"])
  })
})

it("the proxy lets Stripe through without a session, and nothing else", async () => {
  const { config } = await import("@/proxy")
  const guarded = (path: string) => new RegExp(`^${config.matcher[0]}$`).test(path)
  expect(guarded("/api/stripe/webhook")).toBe(false)
  for (const path of ["/packs", "/admin/codes", "/api/export"]) expect(guarded(path)).toBe(true)
})
