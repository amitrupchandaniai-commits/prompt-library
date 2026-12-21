// Reading a pack written as a markdown file, kept apart from the database part
// so it can be tested. The files themselves hold paid pack text and stay in
// packs-private/, which git ignores.
//
// Each item looks like this (a " ★" after the title marks a free sample):
//
//   ### 1. Title ★
//   One line saying what the prompt is for.
//   ```text
//   The prompt.
//   ```
//   **Example input:** ...
//   **Tip:** ...

export const PACK_ITEMS = 45
export const PACK_CORE_ITEMS = 40
export const PACK_FREE_SAMPLES = 10
export const PACK_FRAMEWORK = "co-star"

export type PackMarkdownPrompt = {
  section: "core" | "kit"
  position: number
  title: string
  purpose: string
  prompt_text: string
  example_input: string
  tip: string
  framework: string
  is_free_sample: boolean
}

const HEADING = /^### (\d+)\. (.+)$/
const STAR = " ★"
const EXAMPLE = "**Example input:** "
const TIP = "**Tip:** "

/** A pack markdown file to pack_prompts rows. Throws one error listing every problem. */
export function parsePackMarkdown(text: string): PackMarkdownPrompt[] {
  const lines = text.replace(/^﻿/, "").split(/\r?\n/)
  const problems: string[] = []
  const prompts: PackMarkdownPrompt[] = []
  const numbers: number[] = []

  let i = 0
  // Skips blank lines and "#" / "##" headings; anything else is reported once per item.
  const skipToNextItem = (after: string) => {
    let reported = false
    while (i < lines.length && !lines[i].startsWith("### ")) {
      const line = lines[i].trim()
      if (line !== "" && !/^##? /.test(line) && !reported) {
        problems.push(`Line ${i + 1}: unexpected text after ${after}.`)
        reported = true
      }
      i++
    }
  }

  // The introduction before the first item can say anything.
  while (i < lines.length && !lines[i].startsWith("### ")) i++

  while (i < lines.length) {
    const heading = HEADING.exec(lines[i].trimEnd())
    if (!heading) {
      problems.push(`Line ${i + 1}: a "###" heading must look like "### 12. Title".`)
      i++
      skipToNextItem("that heading")
      continue
    }
    const number = Number(heading[1])
    const isFree = heading[2].endsWith(STAR)
    const title = (isFree ? heading[2].slice(0, -STAR.length) : heading[2]).trim()
    const where = `Item ${number}`
    numbers.push(number)
    i++

    let ok = true
    const miss = (what: string) => {
      problems.push(`${where}: ${what} (line ${Math.min(i, lines.length - 1) + 1}).`)
      ok = false
    }
    if (!title) miss("the title is empty")
    if (title.includes("★")) miss('"★" can only come at the end of the title, after one space')

    const purpose = (lines[i] ?? "").trim()
    if (!purpose || purpose.startsWith("```") || purpose.startsWith("**") || purpose.startsWith("#")) {
      miss("the line after the title must be the purpose")
    } else i++

    const promptLines: string[] = []
    if (ok && (lines[i] ?? "").trimEnd() !== "```text") miss("the purpose must be followed by a ```text block")
    if (ok) {
      i++
      while (i < lines.length && lines[i].trimEnd() !== "```") promptLines.push(lines[i++])
      if (i >= lines.length) miss("the ```text block is never closed")
      else i++
    }
    const promptText = promptLines.join("\n").trim()
    if (ok && !promptText) miss("the prompt is empty")

    let exampleInput = ""
    if (ok) {
      if ((lines[i] ?? "").startsWith(EXAMPLE)) exampleInput = lines[i++].slice(EXAMPLE.length).trim()
      if (!exampleInput) miss('the prompt must be followed by "**Example input:** ..."')
    }
    let tip = ""
    if (ok) {
      if ((lines[i] ?? "").startsWith(TIP)) tip = lines[i++].slice(TIP.length).trim()
      if (!tip) miss('the example input must be followed by "**Tip:** ..."')
    }
    if (ok) skipToNextItem(`the tip of item ${number}`)
    else while (i < lines.length && !lines[i].startsWith("### ")) i++

    prompts.push({
      section: number <= PACK_CORE_ITEMS ? "core" : "kit",
      position: number,
      title,
      purpose,
      prompt_text: promptText,
      example_input: exampleInput,
      tip,
      framework: PACK_FRAMEWORK,
      is_free_sample: isFree,
    })
  }

  const expected = Array.from({ length: PACK_ITEMS }, (_, n) => n + 1)
  if (numbers.length !== PACK_ITEMS) {
    problems.push(`The file must have exactly ${PACK_ITEMS} items, but it has ${numbers.length}.`)
  }
  if (numbers.length !== PACK_ITEMS || numbers.some((n, at) => n !== expected[at])) {
    const at = numbers.findIndex((n, index) => n !== index + 1)
    if (at !== -1) problems.push(`The items must be numbered 1 to ${PACK_ITEMS} in order: item ${at + 1} in the file is numbered ${numbers[at]}.`)
  }
  const free = prompts.filter((p) => p.is_free_sample).length
  if (free !== PACK_FREE_SAMPLES) {
    problems.push(`Exactly ${PACK_FREE_SAMPLES} items must end with " ★" (free samples), but ${free} do.`)
  }
  const seen = new Set<string>()
  for (const p of prompts) {
    if (p.title && seen.has(p.title)) problems.push(`The title "${p.title}" is used twice.`)
    seen.add(p.title)
  }

  if (problems.length > 0) throw new Error(problems.join("\n"))
  return prompts
}
