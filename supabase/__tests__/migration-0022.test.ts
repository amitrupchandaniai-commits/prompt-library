import type { PGlite } from "@electric-sql/pglite"
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest"
import { createTestDb, runAs } from "./test-db"

const ADMIN = "00000000-0000-4000-8000-000000000001"
const USER = "00000000-0000-4000-8000-000000000002"
const OTHER = "00000000-0000-4000-8000-000000000003"
const DEMO = "00000000-0000-4000-8000-000000000004"
const PACK = "00000000-0000-4000-8000-0000000000a1"
const PACK_2 = "00000000-0000-4000-8000-0000000000a2"
const DRAFT = "00000000-0000-4000-8000-0000000000a3"

let db: PGlite
const as = <T = Record<string, unknown>>(who: string, sql: string, params?: unknown[]) => runAs<T>(db, who, sql, params)
const server = <T = Record<string, unknown>>(sql: string, params?: unknown[]) => as<T>("service", sql, params)
const titles = async (who: string) =>
  (await as<{ title: string }>(who, "select title from pack_prompts order by title")).map((r) => r.title)

const buy = (user: string, pack: string, edition: string, session: string) =>
  server("select fulfil_pack_purchase($1, $2, $3, 2900, 'usd', $4, $5, true)", [user, pack, edition, session, `pi_${session}`])
const setStatus = (session: string, status: string) => server("select set_purchase_status($1, $2)", [`pi_${session}`, status])
const sync = (user: string, status: string, accessUntil: string, syncedAt: string) =>
  server(
    `select sync_subscription('sub_1', $1, 'cus_1', $2, 'month', now() + interval '20 days', null, true,
      now() + $3::interval, now() + $4::interval)`,
    [user, status, accessUntil, syncedAt]
  )
const makeCodes = (pack: string, edition: string, ...hashes: string[]) =>
  server("select create_unlock_codes('Batch', 'etsy', $1, $2, $3, $4)", [pack, edition, ADMIN, hashes])
const redeem = async (user: string, hash: string) =>
  (await server<{ r: { status: string; slug?: string } }>("select redeem_unlock_code($1, $2) as r", [user, hash]))[0].r

beforeAll(async () => {
  db = await createTestDb()
  await db.query(
    `insert into auth.users (id, email, raw_app_meta_data) values ($1, 'a@example.com', '{}'), ($2, 'b@example.com', '{}'),
      ($3, 'c@example.com', null), ($4, 'demo@example.com', '{"is_demo": true}')`,
    [ADMIN, USER, OTHER, DEMO]
  )
  await db.exec("alter table profiles disable trigger user")
  await db.query("update profiles set is_admin = true where id = $1", [ADMIN])
  await db.exec("alter table profiles enable trigger user")
  await db.query(
    `insert into packs (id, slug, name, is_published) values
      ($1, 'one', 'One', true), ($2, 'two', 'Two', true), ($3, 'draft', 'Draft', false)`,
    [PACK, PACK_2, DRAFT]
  )
  // Made-up prompts only: real pack text must never be in this repository.
  await db.query(
    `insert into pack_prompts (pack_id, title, prompt_text, section, is_free_sample) values
      ($1, 'one core', 'x', 'core', false), ($1, 'one free', 'x', 'core', true), ($1, 'one kit', 'x', 'kit', false),
      ($2, 'two core', 'x', 'core', false),
      ($3, 'draft core', 'x', 'core', false), ($3, 'draft free', 'x', 'core', true)`,
    [PACK, PACK_2, DRAFT]
  )
}, 60_000)

afterAll(() => db?.close())

beforeEach(async () => {
  await db.exec(
    "truncate entitlements, pack_purchases, subscriptions, unlock_codes, unlock_code_batches, ai_runs, ai_usage_log cascade"
  )
})

describe("who can read pack prompts", () => {
  // The admin can preview everything since 0029: see its test.
  it("shows only published free samples to signed-in users and the demo account", async () => {
    for (const who of [USER, DEMO]) expect(await titles(who)).toEqual(["one free"])
    await expect(titles("anon")).rejects.toThrow(/permission denied/)
  })

  it("opens the core prompts, not the kits, to a core buyer, and nothing to anyone else", async () => {
    await buy(USER, PACK, "core", "s1")
    expect(await titles(USER)).toEqual(["one core", "one free"])
    expect(await titles(OTHER)).toEqual(["one free"])
  })

  it("opens the kits with the kit edition", async () => {
    await buy(USER, PACK, "kit", "s1")
    expect(await titles(USER)).toEqual(["one core", "one free", "one kit"])
  })

  it("opens every published pack to Pro, including one published later, but no drafts", async () => {
    await sync(USER, "active", "20 days", "0 seconds")
    expect(await titles(USER)).toEqual(["one core", "one free", "one kit", "two core"])
    await db.query("update packs set is_published = true where id = $1", [DRAFT])
    expect(await titles(USER)).toContain("draft core")
    await db.query("update packs set is_published = false where id = $1", [DRAFT])
  })

  it("keeps a bought pack readable if it's later unpublished", async () => {
    await buy(USER, PACK_2, "core", "s1")
    await db.query("update packs set is_published = false where id = $1", [PACK_2])
    expect(await titles(USER)).toContain("two core")
    expect(await as(USER, "select id from packs where id = $1", [PACK_2])).toHaveLength(1)
    await db.query("update packs set is_published = true where id = $1", [PACK_2])
  })

  it("stops access when an entitlement expires", async () => {
    await sync(USER, "canceled", "0 seconds", "0 seconds")
    expect(await titles(USER)).toEqual(["one free"])
  })

  it("gives the demo account free samples only, even if it holds an entitlement", async () => {
    await buy(DEMO, PACK, "kit", "s1")
    expect(await titles(DEMO)).toEqual(["one free"])
  })

  it("shows drafts in the pack list only to the admin, and counts without titles", async () => {
    const slugs = async (who: string) => (await as<{ slug: string }>(who, "select slug from packs order by slug")).map((r) => r.slug)
    expect(await slugs(USER)).toEqual(["one", "two"])
    expect(await slugs(ADMIN)).toEqual(["draft", "one", "two"])
    const counts = await as<{ section: string; total: number }>(
      USER,
      "select section, total from pack_prompt_counts() where pack_id = $1 order by section",
      [PACK]
    )
    expect(counts.map((c) => [c.section, Number(c.total)])).toEqual([["core", 2], ["kit", 1]])
    expect(await as(USER, "select * from pack_prompt_counts() where pack_id = $1", [DRAFT])).toHaveLength(0)
  })
})

describe("what users can't do", () => {
  it.each([
    ["insert into entitlements (user_id, pack_id, source) values (auth.uid(), null, 'subscription')"],
    ["update entitlements set expires_at = null"],
    ["insert into pack_prompts (pack_id, title, prompt_text) select id, 'x', 'x' from packs"],
    ["update packs set core_price_cents = 100"],
    ["update pack_purchases set credit_used_at = null"],
    ["delete from ai_runs"],
    ["select * from unlock_codes"],
    ["select * from unlock_code_batches"],
    ["select * from stripe_customers"],
    ["select * from stripe_events"],
    ["select redeem_unlock_code(auth.uid(), 'h')"],
    ["select fulfil_pack_purchase(auth.uid(), null, 'kit', 0, 'usd', 's', 'p', true)"],
    ["select set_purchase_status('p', 'paid')"],
    ["select sync_subscription('s', auth.uid(), 'c', 'active', 'year', now(), null, true, now(), now())"],
    ["select create_unlock_codes('x', 'etsy', null, 'core', null, '{}')"],
    ["select * from unlock_code_batch_summary()"],
    ["select reserve_ai_run(auth.uid(), 'x', 0, null, null, null, 100)"],
    ["select * from ai_usage_since(auth.uid(), now())"],
  ])("%s", async (sql) => {
    await expect(as(USER, sql)).rejects.toThrow(/permission denied/)
    await expect(as(ADMIN, sql)).rejects.toThrow(/permission denied/)
    await expect(as("anon", sql)).rejects.toThrow(/permission denied/)
  })

  it("hides entitlements, purchases and subscriptions from other users", async () => {
    await buy(USER, PACK, "core", "s1")
    await sync(USER, "active", "20 days", "0 seconds")
    for (const [table, rows] of [["entitlements", 2], ["pack_purchases", 1], ["subscriptions", 1]] as const) {
      expect(await as(USER, `select * from ${table}`)).toHaveLength(rows)
      expect(await as(OTHER, `select * from ${table}`)).toHaveLength(0)
    }
  })
})

describe("purchases and subscriptions", () => {
  it("grants a purchase once, however often it's delivered", async () => {
    await buy(USER, PACK, "core", "s1")
    await buy(USER, PACK, "core", "s1")
    expect(await server("select id from pack_purchases")).toHaveLength(1)
    expect(await server("select id from entitlements")).toHaveLength(1)
  })

  it("suspends on a dispute, restores if won, and ends for good on a refund", async () => {
    await buy(USER, PACK, "core", "s1")
    await setStatus("s1", "disputed")
    expect(await titles(USER)).toEqual(["one free"])
    await setStatus("s1", "paid")
    expect(await titles(USER)).toContain("one core")
    await setStatus("s1", "refunded")
    await setStatus("s1", "paid")
    expect(await titles(USER)).toEqual(["one free"])
  })

  it("a refund ends only that purchase", async () => {
    await buy(USER, PACK, "core", "s1")
    await buy(USER, PACK, "kit", "s2")
    await setStatus("s2", "refunded")
    expect(await titles(USER)).toEqual(["one core", "one free"])
  })

  it("ignores subscription state older than what's saved", async () => {
    await sync(USER, "canceled", "0 seconds", "10 seconds")
    await sync(USER, "active", "20 days", "0 seconds")
    expect(await as(USER, "select status from subscriptions")).toEqual([{ status: "canceled" }])
    expect(await titles(USER)).toEqual(["one free"])
  })
})

describe("unlock codes", () => {
  it("works once", async () => {
    await makeCodes(PACK, "core", "h1", "h2")
    expect(await redeem(USER, "h1")).toEqual({ status: "redeemed", slug: "one" })
    expect(await titles(USER)).toEqual(["one core", "one free"])
    expect(await redeem(OTHER, "h1")).toEqual({ status: "invalid" })
    expect(await redeem(OTHER, "nope")).toEqual({ status: "invalid" })
    const [batch] = await server<{ total: number; used: number }>("select total, used from unlock_code_batch_summary()")
    expect([Number(batch.total), Number(batch.used)]).toEqual([2, 1])
  })

  it("doesn't use up a code for something already owned, but allows a kit upgrade", async () => {
    await makeCodes(PACK, "core", "c1", "c2")
    await makeCodes(PACK, "kit", "k1")
    await redeem(USER, "c1")
    expect((await redeem(USER, "c2")).status).toBe("already_owned")
    expect((await redeem(OTHER, "c2")).status).toBe("redeemed")
    expect((await redeem(USER, "k1")).status).toBe("redeemed")
    expect(await titles(USER)).toContain("one kit")
  })

  it("lets a Pro user redeem a code to keep the pack", async () => {
    await sync(USER, "active", "20 days", "0 seconds")
    await makeCodes(PACK, "core", "h1")
    expect((await redeem(USER, "h1")).status).toBe("redeemed")
  })
})

describe("AI limits", () => {
  type Reserved = { run_id?: string; reason?: string; left_usd?: number }
  const reserve = async (user: string, maxCost: number, o: { runs?: number | null; cap?: number | null; site?: number } = {}) =>
    (
      await server<{ r: Reserved }>(
        "select reserve_ai_run($1, 'prompt_tester', $2, $3, $4, date_trunc('month', now()), $5) as r",
        [user, maxCost, o.runs ?? null, o.cap === undefined ? 3 : o.cap, o.site ?? 5]
      )
    )[0].r
  const spend = (user: string | null, cost: number, feature = "prompt_tester", when = "now()") =>
    db.query(
      `insert into ai_usage_log (user_id, feature, provider, model, cost_usd, created_at) values ($1, $2, 'anthropic', 'm', $3, ${when})`,
      [user, feature, cost]
    )
  const finishAll = () => db.exec("update ai_runs set finished_at = now()")

  it("stops a free user after five runs", async () => {
    for (let i = 0; i < 5; i++) {
      expect(await reserve(USER, 0.01, { runs: 5, cap: 0.5 })).toHaveProperty("run_id")
      await finishAll()
    }
    expect(await reserve(USER, 0.01, { runs: 5, cap: 0.5 })).toEqual({ reason: "run_limit" })
    expect(await reserve(OTHER, 0.01, { runs: 5, cap: 0.5 })).toHaveProperty("run_id")
  })

  it("won't start a run that could cost more than what's left this month", async () => {
    await spend(USER, 2.9)
    const refused = await reserve(USER, 0.2)
    expect(refused.reason).toBe("user_cap")
    expect(Number(refused.left_usd)).toBeCloseTo(0.1)
    expect(await reserve(USER, 0.1)).toHaveProperty("run_id")
  })

  it("counts runs still going, so parallel presses can't pass the limit", async () => {
    expect(await reserve(USER, 2)).toHaveProperty("run_id")
    expect((await reserve(USER, 2)).reason).toBe("user_cap")
    await db.exec("update ai_runs set created_at = now() - interval '16 minutes'")
    expect(await reserve(USER, 2)).toHaveProperty("run_id")
  })

  it("starts again next month, and leaves Prompt Scout out of a user's allowance", async () => {
    await spend(USER, 3, "prompt_tester", "date_trunc('month', now()) - interval '1 second'")
    await spend(USER, 1, "prompt_scout")
    await spend(USER, 1, "trend_detection")
    expect(await reserve(USER, 3, { site: 100 })).toHaveProperty("run_id")
  })

  it("stops everyone at the site-wide daily cap, counting every feature and system calls", async () => {
    await spend(OTHER, 2, "prompt_scout")
    await spend(null, 1)
    await reserve(OTHER, 1.5)
    expect(await reserve(USER, 0.6)).toEqual({ reason: "site_cap" })
    expect(await reserve(USER, 0.5)).toHaveProperty("run_id")
  })

  it("counts only today toward the site-wide cap", async () => {
    await spend(OTHER, 5, "prompt_tester", "(date_trunc('day', now() at time zone 'utc') at time zone 'utc') - interval '1 second'")
    expect(await reserve(USER, 0.5)).toHaveProperty("run_id")
  })

  it("doesn't count a Prompt Scout run against the admin", async () => {
    expect(await reserve(ADMIN, 0.25, { cap: null })).toHaveProperty("run_id")
    const [usage] = await server<{ runs: number; spent_usd: string }>(
      "select * from ai_usage_since($1, date_trunc('month', now()))",
      [ADMIN]
    )
    expect([Number(usage.runs), Number(usage.spent_usd)]).toEqual([0, 0])
  })
})
