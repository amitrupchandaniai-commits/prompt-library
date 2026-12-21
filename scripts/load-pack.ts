// Loads one pack written as a markdown file in packs-private/new/ into the
// database named in .env.local, as an unpublished pack (a draft only the admin
// can see). This repository is public and the files hold paid pack text, so
// they stay in packs-private/, which git ignores.
//
// Shows what it would do unless you add --apply.
//
//   npm run load-pack-md -- teachers.md --slug teachers --name "Teachers AI Pack" --sort-order 5 --description "..."
//   npm run load-pack-md -- teachers.md --slug teachers --name "Teachers AI Pack" --sort-order 5 --description "..." --apply
//
// The file must have exactly 45 items numbered 1 to 45 in order, 10 of them
// free samples (see lib/pack-markdown.ts for the format). Items 1 to 40 are the
// core pack and 41 to 45 the workflow kits. Prices are $29 core and $49 with kits.
//
// It only ever adds a new pack: if the slug is already used it stops and
// changes nothing. To update a pack that exists, use scripts/load-pack.mjs.
import { readFileSync } from "node:fs"
import { basename, join } from "node:path"
import { parseArgs } from "node:util"
import { PACK_FRAMEWORK, parsePackMarkdown, type PackMarkdownPrompt } from "@/lib/pack-markdown"
import { createServiceClient } from "@/lib/supabase/service"

const PACK_FOLDER = "packs-private/new"
const CORE_PRICE_CENTS = 2900
const KIT_PRICE_CENTS = 4900

function fail(message: string): never {
  console.error(message)
  process.exit(1)
}

async function main() {
  const { values: opts, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      slug: { type: "string" },
      name: { type: "string" },
      description: { type: "string" },
      "sort-order": { type: "string" },
      apply: { type: "boolean" },
    },
  })
  const [file] = positionals
  if (!file || !opts.slug || !opts.name) {
    fail('Usage: npm run load-pack-md -- <file.md> --slug my-pack --name "My Pack" [--sort-order 5] [--description "..."] [--apply]')
  }
  if (file !== basename(file) || !file.endsWith(".md")) fail(`Give just the name of a .md file in ${PACK_FOLDER}/, for example teachers.md.`)
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(opts.slug)) fail("The slug can only use lowercase letters, numbers and single dashes.")
  const sortOrder = opts["sort-order"] === undefined ? 0 : Number(opts["sort-order"])
  if (!Number.isInteger(sortOrder) || sortOrder < 0) fail("--sort-order must be a whole number, 0 or more.")
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    fail("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.local")
  }

  let prompts: PackMarkdownPrompt[]
  try {
    prompts = parsePackMarkdown(readFileSync(join(PACK_FOLDER, file), "utf8"))
  } catch (err) {
    fail(`Can't load ${PACK_FOLDER}/${file}. Nothing was changed.\n${(err as Error).message}`)
  }

  const supabase = createServiceClient()
  const { data: existing, error: readError } = await supabase.from("packs").select("id, name").eq("slug", opts.slug).maybeSingle()
  if (readError) fail(`Couldn't read the packs table: ${readError.message}`)
  if (existing) fail(`A pack with the slug "${opts.slug}" already exists (${existing.name}). Nothing was changed.`)

  const count = (keep: (p: PackMarkdownPrompt) => boolean) => prompts.filter(keep).length
  console.log(`Database: ${new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).host}`)
  console.log(`Pack: ${opts.name} (${opts.slug}), new, sort order ${sortOrder}`)
  console.log(`Prices: $${CORE_PRICE_CENTS / 100} core, $${KIT_PRICE_CENTS / 100} with kits. Framework: ${PACK_FRAMEWORK}`)
  console.log("Status: draft (only you can see it)")
  console.log(
    `Prompts: ${prompts.length} (${count((p) => p.section === "core")} core, ${count((p) => p.section === "kit")} kit), ${count((p) => p.is_free_sample)} free samples`
  )
  if (!opts.apply) {
    console.log("\nNothing was changed. Add --apply to save this.")
    return
  }

  // A plain insert, never an upsert: the unique slug makes the database itself
  // refuse a pack that appeared since the check above.
  const { data: pack, error: packError } = await supabase
    .from("packs")
    .insert({
      slug: opts.slug,
      name: opts.name,
      description: opts.description ?? null,
      sort_order: sortOrder,
      core_price_cents: CORE_PRICE_CENTS,
      kit_price_cents: KIT_PRICE_CENTS,
      is_published: false,
    })
    .select("id")
    .single()
  if (packError) fail(`Couldn't add the pack. Nothing was changed: ${packError.message}`)

  const { error: promptsError } = await supabase.from("pack_prompts").insert(prompts.map((p) => ({ ...p, pack_id: pack.id })))
  if (promptsError) {
    // Takes back only the pack row this run just added, so no pack is left half loaded.
    const { error: undoError } = await supabase.from("packs").delete().eq("id", pack.id)
    fail(
      `Couldn't save the prompts: ${promptsError.message}\n` +
        (undoError ? `The empty pack "${opts.slug}" is still there and needs deleting by hand: ${undoError.message}` : "The new pack was removed again, so nothing was changed.")
    )
  }
  console.log("\nSaved.")
}

main().catch((err) => fail(err instanceof Error ? err.message : String(err)))
