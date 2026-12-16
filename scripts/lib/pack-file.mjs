// Reading a pack spreadsheet, kept apart from the database part so it can be tested.

const COLUMNS = {
  title: ["title", "name"],
  purpose: ["purpose"],
  prompt_text: ["prompt", "prompttext"],
  example_input: ["exampleinput", "example"],
  tip: ["tip"],
  framework: ["framework"],
  free: ["freesample", "free"],
  section: ["section", "edition"],
}

const FRAMEWORK_IDS = { costar: "co-star", risen: "risen", rtf: "rtf", crispe: "crispe" }
const YES = new Set(["yes", "y", "true", "1", "x"])
const NO = new Set(["", "no", "n", "false", "0"])
const CORE = new Set(["", "core"])
const KIT = new Set(["kit", "kits", "workflow", "workflowkit", "workflowkits"])

const squash = (value) => String(value ?? "").toLowerCase().replace(/[^a-z0-9]/g, "")

/** Spreadsheet rows (header -> cell) to pack_prompts rows. Throws one error listing every problem. */
export function parsePackRows(rows) {
  if (rows.length === 0) throw new Error("The file has no rows.")

  const headers = [...new Set(rows.flatMap((row) => Object.keys(row)))]
  const headerFor = Object.fromEntries(
    Object.entries(COLUMNS).map(([field, names]) => [field, headers.find((h) => names.includes(squash(h)))])
  )
  const problems = []
  if (!headerFor.title) problems.push('There is no "Title" column.')
  if (!headerFor.prompt_text) problems.push('There is no "Prompt" column.')
  if (problems.length > 0) throw new Error(problems.join("\n"))

  const seen = new Set()
  const prompts = []
  rows.forEach((row, i) => {
    const cell = (field) => String(headerFor[field] ? (row[headerFor[field]] ?? "") : "").trim()
    const where = `Row ${i + 2}`
    const title = cell("title")
    const promptText = cell("prompt_text")
    if (!title && !promptText) return
    if (!title) problems.push(`${where}: no title.`)
    if (!promptText) problems.push(`${where}: no prompt text.`)
    if (title && seen.has(title)) problems.push(`${where}: the title "${title}" is used twice.`)
    seen.add(title)

    const free = cell("free").toLowerCase()
    if (!YES.has(free) && !NO.has(free)) problems.push(`${where}: "${free}" in the free sample column should be yes or no.`)
    const section = squash(cell("section"))
    if (!CORE.has(section) && !KIT.has(section)) problems.push(`${where}: "${cell("section")}" in the section column should be core or kit.`)

    prompts.push({
      section: KIT.has(section) ? "kit" : "core",
      position: prompts.length,
      title,
      purpose: cell("purpose") || null,
      prompt_text: promptText,
      example_input: cell("example_input") || null,
      tip: cell("tip") || null,
      framework: FRAMEWORK_IDS[squash(cell("framework"))] ?? (cell("framework") || null),
      is_free_sample: YES.has(free),
    })
  })
  if (problems.length > 0) throw new Error(problems.join("\n"))
  if (prompts.length === 0) throw new Error("The file has no prompts.")
  return prompts
}

/** "29" or "$29.50" to cents, "none" to null. */
export function parsePrice(text) {
  if (text.toLowerCase() === "none") return null
  const dollars = Number(text.replace("$", ""))
  if (!Number.isFinite(dollars) || dollars < 1) throw new Error(`"${text}" isn't a price. Use a number of dollars, like 29.`)
  return Math.round(dollars * 100)
}
