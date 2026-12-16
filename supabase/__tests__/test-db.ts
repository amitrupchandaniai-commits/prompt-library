import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm"
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto"
import { vector } from "@electric-sql/pglite-pgvector"

// Runs every migration, in order, in an in-memory Postgres. No network, no real data.

// The parts of a Supabase project the migrations rely on.
const SUPABASE_STUB = `
  create role anon; create role authenticated; create role service_role bypassrls;
  create schema extensions; create schema auth;
  set search_path = "$user", public, extensions;
  create table auth.users (
    id uuid primary key, email text, phone text, encrypted_password text,
    email_change text, phone_change text,
    raw_app_meta_data jsonb, raw_user_meta_data jsonb
  );
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create function auth.role() returns text language sql stable as $$ select current_user::text $$;
  grant usage on schema public, auth, extensions to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
`

/** Every migration, or only those before `before` (e.g. "0024") to test what one does to existing rows. */
export async function createTestDb(before = "9999"): Promise<PGlite> {
  const db = await PGlite.create({ extensions: { vector, pg_trgm, pgcrypto } })
  await db.exec(SUPABASE_STUB)
  await applyMigrations(db, (file) => file < before)
  return db
}

export async function applyMigrations(db: PGlite, include: (file: string) => boolean): Promise<void> {
  const dir = path.resolve(__dirname, "../migrations")
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql") && include(f)).sort()) {
    await db.exec(readFileSync(path.join(dir, file), "utf8"))
  }
}

/** Runs one statement as a signed-in user, a signed-out visitor ("anon") or the server ("service"). */
export async function runAs<T>(db: PGlite, who: string, sql: string, params: unknown[] = []): Promise<T[]> {
  return db.transaction(async (tx) => {
    const role = who === "anon" ? "anon" : who === "service" ? "service_role" : "authenticated"
    await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [role === "authenticated" ? who : ""])
    await tx.exec(`set local role ${role}`)
    return (await tx.query<T>(sql, params)).rows
  })
}
