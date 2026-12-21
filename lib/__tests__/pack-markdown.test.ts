import { describe, expect, it } from "vitest"
import { parsePackMarkdown } from "@/lib/pack-markdown"

const FREE = new Set([1, 5, 9, 13, 17, 21, 25, 29, 33, 41])

function item(n: number, opts: { star?: boolean; title?: string } = {}) {
  const star = opts.star ?? FREE.has(n)
  return [
    `### ${n}. ${opts.title ?? `Title ${n}`}${star ? " ★" : ""}`,
    `Purpose ${n}.`,
    "```text",
    `Context: {{THING}} for ${n}.`,
    "",
    "Response: a list.",
    "```",
    `**Example input:** THING = example ${n}`,
    `**Tip:** Tip ${n}.`,
    "",
  ].join("\n")
}

function pack(change: (items: string[]) => string[] = (items) => items) {
  const items = Array.from({ length: 45 }, (_, i) => item(i + 1))
  return ["# A pack", "", "Intro with a ★ in it.", "", "## First part", "", ...change(items)].join("\n")
}

describe("parsePackMarkdown", () => {
  it("reads 45 items into core and kit rows", () => {
    const prompts = parsePackMarkdown(pack())
    expect(prompts).toHaveLength(45)
    expect(prompts.filter((p) => p.section === "core").map((p) => p.position)).toEqual(
      Array.from({ length: 40 }, (_, i) => i + 1)
    )
    expect(prompts.filter((p) => p.section === "kit").map((p) => p.position)).toEqual([41, 42, 43, 44, 45])
    expect(prompts.filter((p) => p.is_free_sample).map((p) => p.position)).toEqual([...FREE])
    expect(prompts[0]).toEqual({
      section: "core",
      position: 1,
      title: "Title 1",
      purpose: "Purpose 1.",
      prompt_text: "Context: {{THING}} for 1.\n\nResponse: a list.",
      example_input: "THING = example 1",
      tip: "Tip 1.",
      framework: "co-star",
      is_free_sample: true,
    })
  })

  it("reads Windows line endings and section headings between items", () => {
    const text = pack((items) => items.map((it, i) => (i === 20 ? `## Another part\n\n${it}` : it))).replace(/\n/g, "\r\n")
    const prompts = parsePackMarkdown(text)
    expect(prompts).toHaveLength(45)
    expect(prompts[20].title).toBe("Title 21")
    expect(prompts[44].tip).toBe("Tip 45.")
  })

  it("keeps a ### line inside a prompt as prompt text", () => {
    const text = pack((items) => {
      items[1] = items[1].replace("Response: a list.", "### 99. Not an item")
      return items
    })
    expect(parsePackMarkdown(text)[1].prompt_text).toContain("### 99. Not an item")
  })

  it("refuses a file with too few or too many items", () => {
    expect(() => parsePackMarkdown(pack((items) => items.slice(0, 44)))).toThrow("exactly 45 items, but it has 44")
    expect(() => parsePackMarkdown(pack((items) => [...items, item(46, { star: false })]))).toThrow(
      "exactly 45 items, but it has 46"
    )
    expect(() => parsePackMarkdown("# Nothing here")).toThrow("but it has 0")
  })

  it("refuses items that are out of order or repeat a number", () => {
    const swapped = pack((items) => {
      ;[items[2], items[3]] = [items[3], items[2]]
      return items
    })
    expect(() => parsePackMarkdown(swapped)).toThrow("item 3 in the file is numbered 4")
    const repeated = pack((items) => {
      items[6] = item(6, { title: "Another", star: false })
      return items
    })
    expect(() => parsePackMarkdown(repeated)).toThrow("item 7 in the file is numbered 6")
  })

  it("refuses the wrong number of free samples", () => {
    expect(() => parsePackMarkdown(pack((items) => items.map((it, i) => (i === 0 ? item(1, { star: false }) : it))))).toThrow(
      "but 9 do"
    )
    expect(() => parsePackMarkdown(pack((items) => items.map((it, i) => (i === 1 ? item(2, { star: true }) : it))))).toThrow(
      "but 11 do"
    )
  })

  it("names the item with a missing part", () => {
    const without = (n: number, part: RegExp) => pack((items) => items.map((it, i) => (i === n - 1 ? it.replace(part, "") : it)))
    expect(() => parsePackMarkdown(without(3, /Purpose 3\.\n/))).toThrow("Item 3: the line after the title must be the purpose")
    expect(() => parsePackMarkdown(without(4, /```text\n/))).toThrow("Item 4: the purpose must be followed by a ```text block")
    expect(() => parsePackMarkdown(without(5, /\*\*Example input:\*\* .*\n/))).toThrow("Item 5: the prompt must be followed by")
    expect(() => parsePackMarkdown(without(6, /\*\*Tip:\*\* .*\n/))).toThrow("Item 6: the example input must be followed by")
    expect(() => parsePackMarkdown(without(7, /Context: [^]*Response: a list\.\n/))).toThrow("Item 7: the prompt is empty")
  })

  it("refuses stray text, bad headings and repeated titles, all in one error", () => {
    const text = pack((items) => {
      items[9] = `${items[9]}A stray line.\n`
      items[11] = items[11].replace("### 12. Title 12", "### Title twelve")
      items[13] = item(14, { title: "Title 13" })
      return items
    })
    let message = ""
    try {
      parsePackMarkdown(text)
    } catch (err) {
      message = (err as Error).message
    }
    expect(message).toContain("unexpected text after the tip of item 10")
    expect(message).toContain('a "###" heading must look like')
    expect(message).toContain('The title "Title 13" is used twice.')
  })
})
