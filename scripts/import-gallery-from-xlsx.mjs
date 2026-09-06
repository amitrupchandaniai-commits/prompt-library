// One-off import of gallery_prompts from a curated Excel workbook, as a free
// (no AI cost) alternative/supplement to scripts/seed-gallery-prompts.mjs for
// categories the workbook covers. Reads the "Master Library" sheet only (the
// per-category sheets in the same workbook are just subsets of the same data).
//
// Usage:
//   node --env-file=.env.local scripts/import-gallery-from-xlsx.mjs gallery-prompts.xlsx
//   node --env-file=.env.local scripts/import-gallery-from-xlsx.mjs gallery-prompts.xlsx --count 18 --dry-run
import { createClient } from "@supabase/supabase-js"
import XLSX from "xlsx"

const url = process.env.NEXT_PUBLIC_SUPABASE_URL
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY
if (!url || !serviceRoleKey) {
  console.error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.local")
  process.exit(1)
}

const args = process.argv.slice(2)
const filePath = args.find((a) => !a.startsWith("--"))
if (!filePath) {
  console.error("Usage: node --env-file=.env.local scripts/import-gallery-from-xlsx.mjs <file.xlsx> [--count 18] [--dry-run]")
  process.exit(1)
}
const dryRun = args.includes("--dry-run")
const countArg = args.find((a) => a.startsWith("--count"))
const count = countArg ? Number(countArg.split("=")[1] ?? args[args.indexOf(countArg) + 1]) : 18

// Excel "Category" value -> this app's categories.slug. Only categories with a
// clean, unambiguous match are listed — anything else in the workbook is
// reported as skipped rather than guessed at.
const CATEGORY_SLUG_BY_EXCEL_NAME = {
  "Business & Strategy": "business-strategy",
  "E-commerce": "e-commerce",
  Marketing: "marketing",
  Sales: "sales",
  Operations: "operations",
  "Finance & Investment": "finance",
  "Human Resources": "human-resources",
  "Legal & Compliance": "legal",
  "Prompt Engineering": "prompt-engineering",
  "Productivity & Personal Work": "productivity",
  "Research & Analysis": "research",
  "Writing & Communication": "writing",
  "Education & Learning": "education",
  "Social Media": "social-media",
  SEO: "seo",
  Advertising: "advertising",
  Branding: "branding",
  "Product Development": "product-development",
  "AI Agents": "ai-agents",
  Automation: "automation",
  Coding: "coding",
  "Software Development": "software-development",
  Learning: "learning",
  Healthcare: "healthcare",
  "Image Generation": "image-generation",
  "Video Generation": "video-generation",
}

const VALID_DIFFICULTIES = new Set(["beginner", "intermediate", "advanced"])

/** [CONTEXT] / [GOAL] -> {{CONTEXT}} / {{GOAL}}, matching lib/variables.ts's {{NAME}} convention. */
function bracketsToVariables(text) {
  return text.replace(/\[([A-Za-z0-9 _-]+)\]/g, (_, name) =>
    `{{${name.trim().toUpperCase().replace(/[^A-Z0-9]+/g, "_")}}}`
  )
}

const supabase = createClient(url, serviceRoleKey)

async function main() {
  const wb = XLSX.readFile(filePath)
  const sheet = wb.Sheets["Master Library"]
  if (!sheet) throw new Error(`"Master Library" sheet not found in ${filePath}`)
  const rows = XLSX.utils.sheet_to_json(sheet, { defval: null })

  const byCategory = new Map()
  for (const row of rows) {
    const cat = row["Category"]
    if (!byCategory.has(cat)) byCategory.set(cat, [])
    byCategory.get(cat).push(row)
  }

  const skippedCategories = [...byCategory.keys()].filter((c) => !CATEGORY_SLUG_BY_EXCEL_NAME[c])
  if (skippedCategories.length > 0) {
    console.log("No app category mapping for (skipped):")
    for (const c of skippedCategories) console.log(`  - ${c} (${byCategory.get(c).length} rows)`)
    console.log("")
  }

  const { data: categories, error: catError } = await supabase.from("categories").select("id, name, slug")
  if (catError) throw catError
  const categoryBySlug = new Map(categories.map((c) => [c.slug, c]))

  let totalCreated = 0

  for (const [excelName, slug] of Object.entries(CATEGORY_SLUG_BY_EXCEL_NAME)) {
    const category = categoryBySlug.get(slug)
    if (!category) {
      console.log(`[${excelName}] no categories row for slug "${slug}" — skipping`)
      continue
    }

    const excelRows = byCategory.get(excelName) ?? []
    if (excelRows.length === 0) {
      console.log(`[${category.name}] no rows in workbook for "${excelName}" — skipping`)
      continue
    }

    const { data: existingRows, error: countError } = await supabase
      .from("gallery_prompts")
      .select("title")
      .eq("category_id", category.id)
    if (countError) throw countError
    const seenTitles = new Set((existingRows ?? []).map((r) => r.title))

    const remaining = count - seenTitles.size
    if (remaining <= 0) {
      console.log(`[${category.name}] already has ${seenTitles.size} — skipping`)
      continue
    }

    const candidates = excelRows
      .filter((r) => !seenTitles.has(r["Prompt Name"]))
      .slice(0, remaining)

    const toInsert = candidates.map((r) => {
      const difficulty = (r["User Level"] ?? "").toLowerCase()
      // Two workbook shapes seen so far: one has "Subcategory / Focus" +
      // "Expected Output", the other has plain "Subcategory" and no Expected
      // Output — the "Variables" column also means different things (guidance
      // text in one, a bracket-name list in the other), so only keep it as a
      // note when it actually reads like guidance rather than a bracket list.
      const subcategory = r["Subcategory / Focus"] ?? r["Subcategory"] ?? null
      const variablesRaw = r["Variables"] ?? null
      return {
        category_id: category.id,
        title: r["Prompt Name"],
        description: null,
        prompt_text: bracketsToVariables(r["Ready-to-Use Prompt"] ?? ""),
        tags: [subcategory, r["Prompt Type"]].filter(Boolean).map((s) => s.toLowerCase()),
        use_case: subcategory,
        difficulty: VALID_DIFFICULTIES.has(difficulty) ? difficulty : null,
        instructions: r["Expected Output"] ?? null,
        notes: variablesRaw && variablesRaw.startsWith("Replace") ? variablesRaw : null,
      }
    })

    if (dryRun) {
      for (const p of toInsert) console.log(`  (dry-run) [${category.name}] ${p.title}`)
      totalCreated += toInsert.length
      continue
    }

    const { error: insertError } = await supabase.from("gallery_prompts").insert(toInsert)
    if (insertError) {
      console.error(`  [${category.name}] insert failed:`, insertError.message)
      continue
    }

    totalCreated += toInsert.length
    console.log(`[${category.name}] inserted ${toInsert.length} from "${excelName}"`)
  }

  console.log(`\nDone. ${dryRun ? "Would create" : "Created"} ${totalCreated} gallery prompt(s).`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
