import type { PGlite } from "@electric-sql/pglite"
import { afterAll, beforeAll, expect, it } from "vitest"
import { createTestDb, runAs } from "./test-db"

const ADMIN = "00000000-0000-4000-8000-000000000001"
const USER = "00000000-0000-4000-8000-000000000002"
const DEMO = "00000000-0000-4000-8000-000000000004"
const INSERT = "insert into scout_techniques (name, name_key, description, example, source_url) values ('Few-shot', 'fewshot', 'd', 'e', 'u')"

let db: PGlite

beforeAll(async () => {
  db = await createTestDb()
  await db.query(
    `insert into auth.users (id, email, raw_app_meta_data) values ($1, 'a@example.com', '{}'), ($2, 'b@example.com', '{}'),
      ($3, 'demo@example.com', '{"is_demo": true}')`,
    [ADMIN, USER, DEMO]
  )
  // The demo account is made an admin here to show it's refused even then.
  await db.exec("alter table profiles disable trigger user")
  await db.query("update profiles set is_admin = true where id in ($1, $2)", [ADMIN, DEMO])
  await db.exec("alter table profiles enable trigger user")
}, 60_000)
afterAll(() => db?.close())

it("lets only the admin and the server use the list", async () => {
  await runAs(db, ADMIN, INSERT)
  await expect(runAs(db, "service", INSERT)).rejects.toThrow(/unique/)
  expect(await runAs(db, ADMIN, "select times_seen from scout_techniques")).toEqual([{ times_seen: 1 }])

  for (const who of [USER, DEMO]) {
    expect(await runAs(db, who, "select id from scout_techniques")).toEqual([])
    expect(await runAs(db, who, "update scout_techniques set name = 'x' returning id")).toEqual([])
    expect(await runAs(db, who, "delete from scout_techniques returning id")).toEqual([])
    await expect(runAs(db, who, INSERT.replace("'fewshot'", "'other'"))).rejects.toThrow(/row-level security/)
  }
  await expect(runAs(db, "anon", "select id from scout_techniques")).rejects.toThrow(/permission denied/)
})

it("keeps a technique when its source is deleted", async () => {
  await db.exec(`update scout_techniques set source_id = (select id from sources limit 1);
    delete from sources where id = (select source_id from scout_techniques limit 1)`)
  expect((await db.query("select source_id from scout_techniques")).rows).toEqual([{ source_id: null }])
})
