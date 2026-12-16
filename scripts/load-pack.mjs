// Loads a paid pack's prompts from a spreadsheet (.xlsx or .csv) into the
// database named in .env.local. This repository is public, so the spreadsheet
// must stay out of it: keep it in packs-private/, which git ignores.
//
// Shows what it would do unless you add --apply. Safe to re-run: prompts are
// matched by title and updated. Nothing is ever deleted.
//
//   npm run load-pack -- packs-private/my-pack.xlsx --slug my-pack --name "My Pack"
//   npm run load-pack -- packs-private/my-pack.xlsx --slug my-pack --name "My Pack" --apply
//
// Options: --description "..."  --core-price 29  --kit-price 49 (or none)
//          --publish  --unpublish
//
// Columns: Title and Prompt (both required), Purpose, Example input, Tip,
// Framework, Free sample (yes/no), Section (core/kit).
import { parseArgs } from "node:util"
import { createClient } from "@supabase/supabase-js"
import XLSX from "xlsx"
import { parsePackRows, parsePrice } from "./lib/pack-file.mjs"

function fail(message) {
  console.error(message)
  process.exit(1)
}

const { values: opts, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    slug: { type: "string" },
    name: { type: "string" },
    description: { type: "string" },
    "core-price": { type: "string" },
    "kit-price": { type: "string" },
    publish: { type: "boolean" },
    unpublish: { type: "boolean" },
    apply: { type: "boolean" },
  },
})
const [file] = positionals
if (!file || !opts.slug) fail('Usage: npm run load-pack -- <file.xlsx|file.csv> --slug my-pack --name "My Pack" [--apply]')
if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(opts.slug)) fail("The slug can only use lowercase letters, numbers and single dashes.")

const url = process.env.NEXT_PUBLIC_SUPABASE_URL
const key = process.env.SUPABASE_SERVICE_ROLE_KEY
if (!url || !key) fail("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.local")

let prompts
const pack = { slug: opts.slug }
try {
  const book = XLSX.readFile(file, { codepage: 65001 })
  prompts = parsePackRows(XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]], { defval: "", raw: false }))
  if (opts["core-price"]) pack.core_price_cents = parsePrice(opts["core-price"])
  if (opts["kit-price"]) pack.kit_price_cents = parsePrice(opts["kit-price"])
} catch (err) {
  fail(err.message)
}
if (pack.core_price_cents === null) fail("The core pack needs a price.")
if (opts.name) pack.name = opts.name
if (opts.description) pack.description = opts.description
if (opts.publish) pack.is_published = true
if (opts.unpublish) pack.is_published = false

const supabase = createClient(url, key, { auth: { persistSession: false } })

const { data: existing, error: packError } = await supabase.from("packs").select("*").eq("slug", opts.slug).maybeSingle()
if (packError) fail(`Couldn't read the packs table: ${packError.message}`)
if (!existing && !pack.name) fail("This is a new pack, so it needs --name.")

const result = { core_price_cents: 2900, kit_price_cents: 4900, is_published: false, ...existing, ...pack }
const kitCount = prompts.filter((p) => p.section === "kit").length
if (kitCount > 0 && result.kit_price_cents === null) fail("The file has workflow kit prompts, but the pack has no kit price.")
if (result.kit_price_cents !== null && result.kit_price_cents <= result.core_price_cents) {
  fail("The price with kits must be higher than the core price.")
}

let currentTitles = new Set()
if (existing) {
  const { data, error } = await supabase.from("pack_prompts").select("title").eq("pack_id", existing.id)
  if (error) fail(`Couldn't read the current prompts: ${error.message}`)
  currentTitles = new Set(data.map((p) => p.title))
}
const fileTitles = new Set(prompts.map((p) => p.title))
const leftOver = [...currentTitles].filter((t) => !fileTitles.has(t))

console.log(`Database: ${new URL(url).host}`)
console.log(`Pack: ${result.name} (${result.slug}), ${existing ? "already exists" : "new"}`)
console.log(`Prices: $${result.core_price_cents / 100} core, ${result.kit_price_cents === null ? "no kits" : `$${result.kit_price_cents / 100} with kits`}`)
console.log(`Status: ${result.is_published ? "published" : "draft (only you can see it)"}`)
console.log(`Prompts: ${prompts.length - kitCount} core, ${kitCount} kit, ${prompts.filter((p) => p.is_free_sample).length} free samples`)
console.log(`New: ${prompts.filter((p) => !currentTitles.has(p.title)).length}, updated: ${prompts.filter((p) => currentTitles.has(p.title)).length}`)
if (leftOver.length > 0) console.log(`In the database but not in this file (left alone): ${leftOver.join(", ")}`)

if (!opts.apply) {
  console.log("\nNothing was changed. Add --apply to save this.")
  process.exit(0)
}

// Publishing waits until the prompts are saved, so a pack never goes on sale half loaded.
const { is_published: publish, ...details } = pack
const { data: saved, error: saveError } = await supabase
  .from("packs")
  .upsert({ ...details, name: result.name }, { onConflict: "slug" })
  .select("id")
  .single()
if (saveError) fail(`Couldn't save the pack: ${saveError.message}`)

const { error: promptsError } = await supabase
  .from("pack_prompts")
  .upsert(prompts.map((p) => ({ ...p, pack_id: saved.id })), { onConflict: "pack_id,title" })
if (promptsError) fail(`Couldn't save the prompts: ${promptsError.message}`)

if (publish !== undefined) {
  const { error } = await supabase.from("packs").update({ is_published: publish }).eq("id", saved.id)
  if (error) fail(`The prompts were saved, but the published status couldn't be changed: ${error.message}`)
}
console.log("\nSaved.")
