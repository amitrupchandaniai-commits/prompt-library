import type { User } from "@supabase/supabase-js"

/**
 * The public demo account (app/demo/route.ts) is shared with strangers, so it
 * gets a few extra restrictions: no password/email changes and a much lower
 * daily AI cap. It's identified by `app_metadata.is_demo` (only settable with
 * the service role — see scripts/create-demo-user.mjs and migration 0020) or,
 * as a fallback, by matching DEMO_USER_EMAIL.
 */
export function isDemoUser(user: Pick<User, "email" | "app_metadata"> | null | undefined): boolean {
  if (!user) return false
  if (user.app_metadata?.is_demo === true) return true

  const demoEmail = process.env.DEMO_USER_EMAIL?.trim().toLowerCase()
  return Boolean(demoEmail && user.email?.trim().toLowerCase() === demoEmail)
}

export const DEMO_ACCOUNT_LOCKED_MESSAGE =
  "The demo account's password and email can't be changed."

export const DEMO_TESTS_LOCKED_MESSAGE = "Prompt tests are read-only in the demo account."

export const DEMO_CHAINS_LOCKED_MESSAGE = "Prompt chains are read-only in the demo account."
