// One-off: creates (or resets the password for) a dedicated, pre-confirmed
// test account for the Playwright e2e suite. Not a real user — never used
// outside e2e/.
// Usage: node --env-file=.env.local scripts/create-e2e-test-user.mjs
import { createClient } from "@supabase/supabase-js"
import { randomUUID } from "crypto"

const url = process.env.NEXT_PUBLIC_SUPABASE_URL
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY
if (!url || !serviceRoleKey) {
  console.error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.local")
  process.exit(1)
}

const EMAIL = "e2e-test@amitrupchandani.com"
const PASSWORD = `E2e-${randomUUID()}`

const supabase = createClient(url, serviceRoleKey)

async function main() {
  const { data: existing } = await supabase.auth.admin.listUsers()
  const found = existing?.users.find((u) => u.email === EMAIL)

  if (found) {
    await supabase.auth.admin.updateUserById(found.id, { password: PASSWORD })
    console.log(`Reset password for existing test user ${EMAIL}`)
  } else {
    const { error } = await supabase.auth.admin.createUser({
      email: EMAIL,
      password: PASSWORD,
      email_confirm: true,
      user_metadata: { display_name: "E2E Test User" },
    })
    if (error) throw error
    console.log(`Created test user ${EMAIL}`)
  }

  console.log(`\nAdd these to .env.local:\nE2E_TEST_EMAIL=${EMAIL}\nE2E_TEST_PASSWORD=${PASSWORD}`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
