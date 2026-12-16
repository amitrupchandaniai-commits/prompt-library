import { describe, expect, it } from "vitest"
import { parsePackRows, parsePrice } from "../lib/pack-file.mjs"

describe("parsePackRows", () => {
  it("reads every column and keeps the file's order", () => {
    expect(
      parsePackRows([
        {
          Title: "Made-up A", Purpose: "For tests", Prompt: "Write about {{TOPIC}}", "Example input": "Tea", Tip: "Be brief",
          Framework: "CO-STAR", "Free sample": "Yes", Section: "",
        },
        { Title: "Made-up B", Prompt: "Hello", "Free sample": "", Framework: "My own", Section: "Workflow kit" },
      ])
    ).toEqual([
      {
        section: "core", position: 0, title: "Made-up A", purpose: "For tests", prompt_text: "Write about {{TOPIC}}",
        example_input: "Tea", tip: "Be brief", framework: "co-star", is_free_sample: true,
      },
      {
        section: "kit", position: 1, title: "Made-up B", purpose: null, prompt_text: "Hello",
        example_input: null, tip: null, framework: "My own", is_free_sample: false,
      },
    ])
  })

  it("skips blank rows and lists every problem at once", () => {
    expect(parsePackRows([{ Title: "A", Prompt: "x" }, { Title: "", Prompt: "" }])).toHaveLength(1)
    expect(() =>
      parsePackRows([
        { Title: "A", Prompt: "x", Free: "maybe" },
        { Title: "A", Prompt: "", Free: "" },
      ])
    ).toThrow(/Row 2: "maybe".*\nRow 3: no prompt text\.\nRow 3: the title "A" is used twice/)
  })

  it("needs a title and a prompt column", () => {
    expect(() => parsePackRows([{ Purpose: "x" }])).toThrow(/"Title" column.*\n.*"Prompt" column/)
  })
})

it("parsePrice reads dollars", () => {
  expect([parsePrice("29"), parsePrice("$49.50"), parsePrice("none")]).toEqual([2900, 4950, null])
  expect(() => parsePrice("cheap")).toThrow(/isn't a price/)
})
