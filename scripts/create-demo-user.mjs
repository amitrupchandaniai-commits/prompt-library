// Creates (or resets) the public demo account used by app/demo/route.ts.
// Safe to re-run: wipes and reseeds the account's prompts/collections back to
// a clean starting state, so it's the go-to way to "clean up after" whoever
// was given the /demo link.
// Usage: node --env-file=.env.local scripts/create-demo-user.mjs
import { createClient } from "@supabase/supabase-js"
import { randomUUID } from "crypto"

const url = process.env.NEXT_PUBLIC_SUPABASE_URL
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY
if (!url || !serviceRoleKey) {
  console.error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.local")
  process.exit(1)
}

const EMAIL = "demo@amitrupchandani.com"
const supabase = createClient(url, serviceRoleKey)

async function getOrCreateDemoUser() {
  const existingPassword = process.env.DEMO_USER_PASSWORD
  const { data: existing } = await supabase.auth.admin.listUsers()
  const found = existing?.users.find((u) => u.email === EMAIL)

  if (found) {
    console.log(`Demo user already exists: ${EMAIL} (${found.id})`)
    // Make sure the demo flag is set (app_metadata is service-role only). It
    // drives the app's demo restrictions and the auth.users trigger that
    // blocks password/email changes (migration 0020).
    if (found.app_metadata?.is_demo !== true) {
      const { error } = await supabase.auth.admin.updateUserById(found.id, {
        app_metadata: { ...found.app_metadata, is_demo: true },
      })
      if (error) throw error
    }
    return { id: found.id, password: existingPassword ?? null }
  }

  const password = `Demo-${randomUUID()}`
  const { data, error } = await supabase.auth.admin.createUser({
    email: EMAIL,
    password,
    email_confirm: true,
    user_metadata: { display_name: "Demo" },
    app_metadata: { is_demo: true },
  })
  if (error) throw error
  console.log(`Created demo user: ${EMAIL} (${data.user.id})`)
  return { id: data.user.id, password }
}

async function reseed(userId) {
  // Wipe this account's own content — never touches any other user's data.
  await supabase.from("prompts").delete().eq("user_id", userId)
  await supabase.from("collections").delete().eq("user_id", userId)
  await supabase.from("tags").delete().eq("user_id", userId)

  const { data: galleryPicks, error: galleryError } = await supabase
    .from("gallery_prompts")
    .select("id, title, description, prompt_text, tags, use_case, difficulty, category_id, instructions, notes, example_input, example_output")
    .limit(12)
  if (galleryError) throw galleryError

  const promptIds = []
  for (const g of galleryPicks ?? []) {
    const slug = g.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)/g, "")
      .slice(0, 80)

    const { data: created, error } = await supabase
      .from("prompts")
      .insert({
        user_id: userId,
        title: g.title,
        slug,
        description: g.description,
        prompt_text: g.prompt_text,
        category_id: g.category_id,
        use_case: g.use_case,
        difficulty: g.difficulty,
        instructions: g.instructions,
        notes: g.notes,
        example_input: g.example_input,
        example_output: g.example_output,
        gallery_prompt_id: g.id,
      })
      .select("id")
      .single()
    if (error) {
      console.error(`  Failed to seed "${g.title}":`, error.message)
      continue
    }

    await supabase.from("prompt_versions").insert({
      prompt_id: created.id,
      version_number: 1,
      title: g.title,
      prompt_text: g.prompt_text,
      change_source: "original",
      created_by: userId,
    })

    promptIds.push(created.id)
  }
  console.log(`Seeded ${promptIds.length} prompts.`)

  const { data: collection, error: collectionError } = await supabase
    .from("collections")
    .insert({ user_id: userId, name: "Favorites", description: "A few favorites to get started." })
    .select("id")
    .single()
  if (collectionError) throw collectionError

  const forCollection = promptIds.slice(0, 4)
  if (forCollection.length > 0) {
    await supabase
      .from("collection_prompts")
      .insert(forCollection.map((promptId) => ({ collection_id: collection.id, prompt_id: promptId })))
  }
  console.log(`Created collection "Favorites" with ${forCollection.length} prompts.`)
}

async function main() {
  const { id, password } = await getOrCreateDemoUser()
  await reseed(id)

  console.log(`\nDemo account ready: ${EMAIL}`)
  if (password) {
    console.log(`Add to .env.local (server-only, do not prefix with NEXT_PUBLIC_):`)
    console.log(`DEMO_USER_EMAIL=${EMAIL}`)
    console.log(`DEMO_USER_PASSWORD=${password}`)
  } else {
    console.log(`(Password unchanged — DEMO_USER_PASSWORD in .env.local should already be correct.)`)
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
