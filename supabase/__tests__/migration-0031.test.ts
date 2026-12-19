import type { PGlite } from "@electric-sql/pglite"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { createTestDb, runAs } from "./test-db"

const ANA = "00000000-0000-4000-8000-000000000002"
const BEN = "00000000-0000-4000-8000-000000000003"
const DEMO = "00000000-0000-4000-8000-000000000004"

let db: PGlite
const as = <T = Record<string, unknown>>(who: string, sql: string, params?: unknown[]) => runAs<T>(db, who, sql, params)

const INSERT = "insert into writing_styles (user_id, samples, profile) values ($1, $2, $3)"

beforeAll(async () => {
  db = await createTestDb()
  await db.query(
    `insert into auth.users (id, email, raw_app_meta_data) values ($1, 'a@example.com', '{}'),
      ($2, 'b@example.com', '{}'), ($3, 'demo@example.com', '{"is_demo": true}')`,
    [ANA, BEN, DEMO]
  )
  await as(ANA, INSERT, [ANA, ["Ana's first sample.", "Ana's second sample."], "Short, warm sentences."])
  await as(BEN, INSERT, [BEN, ["Ben's sample."], "Long, formal sentences."])
}, 60_000)

afterAll(() => db.close())

describe("migration 0031", () => {
  it("lets a user read only their own style", async () => {
    expect(await as(ANA, "select user_id, profile from writing_styles")).toEqual([
      { user_id: ANA, profile: "Short, warm sentences." },
    ])
    expect(await as(BEN, "select samples from writing_styles")).toEqual([{ samples: ["Ben's sample."] }])
    expect(await as(ANA, "select * from writing_styles where user_id = $1", [BEN])).toEqual([])
  })

  it("doesn't let a user change or delete another user's style", async () => {
    await as(ANA, "update writing_styles set profile = 'Hacked' where user_id = $1", [BEN])
    await as(ANA, "delete from writing_styles where user_id = $1", [BEN])
    await expect(as(ANA, INSERT, [BEN, ["x"], "Hacked"])).rejects.toThrow(/row-level security|duplicate key/)
    expect(await as(BEN, "select profile from writing_styles")).toEqual([{ profile: "Long, formal sentences." }])
  })

  it("doesn't let a user save a style under someone else's name", async () => {
    await as("service", "delete from writing_styles where user_id = $1", [BEN])
    await expect(as(ANA, INSERT, [BEN, ["x"], "Planted"])).rejects.toThrow(/row-level security/)
    await as(BEN, INSERT, [BEN, ["Ben's sample."], "Long, formal sentences."])
  })

  it("gives signed-out visitors nothing", async () => {
    await expect(as("anon", "select * from writing_styles")).rejects.toThrow(/permission denied/)
    await expect(as("anon", INSERT, [ANA, ["x"], "y"])).rejects.toThrow(/permission denied/)
  })

  it("blocks the demo account from writing", async () => {
    await expect(as(DEMO, INSERT, [DEMO, ["x"], "y"])).rejects.toThrow(/row-level security/)
    await as("service", INSERT, [DEMO, ["Demo sample."], "Demo profile."])
    await as(DEMO, "update writing_styles set profile = 'Changed' where user_id = $1", [DEMO])
    await as(DEMO, "delete from writing_styles where user_id = $1", [DEMO])
    expect(await as(DEMO, "select profile from writing_styles")).toEqual([{ profile: "Demo profile." }])
  })

  it("takes 1 to 3 samples of up to 1,500 characters each", async () => {
    const set = (samples: unknown) => as(ANA, "update writing_styles set samples = $2 where user_id = $1", [ANA, samples])
    await set(["a".repeat(1500), "b", "c"])
    await expect(set(["a".repeat(1501)])).rejects.toThrow(/check constraint/)
    await expect(set(["a", "b", "c", "d"])).rejects.toThrow(/check constraint/)
    await expect(set([])).rejects.toThrow(/check constraint/)
    await expect(set(["a", ""])).rejects.toThrow(/check constraint/)
    await expect(set(["a", null])).rejects.toThrow(/check constraint/)
  })

  it("keeps one style per user, and removes samples and profile together", async () => {
    await expect(as(ANA, INSERT, [ANA, ["again"], "again"])).rejects.toThrow(/duplicate key/)
    await as(ANA, "delete from writing_styles where user_id = $1", [ANA])
    expect(await as("service", "select count(*)::int as n from writing_styles where user_id = $1", [ANA])).toEqual([
      { n: 0 },
    ])
  })

  it("deletes the style when the account is deleted", async () => {
    await db.query("delete from auth.users where id = $1", [BEN])
    expect(await as("service", "select count(*)::int as n from writing_styles where user_id = $1", [BEN])).toEqual([
      { n: 0 },
    ])
  })
})
