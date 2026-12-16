import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { cleanParts, FRAMEWORK_IDS, FRAMEWORK_LIST, FRAMEWORKS, isFrameworkId, partFieldName, readFrameworkForm } from "@/lib/frameworks"
import { applySuggestions, normalizeAnalysis } from "@/lib/framework-analysis"

describe("frameworks", () => {
  it("has the six CO-STAR parts in order", () => {
    expect(FRAMEWORKS["co-star"].parts.map((p) => p.label)).toEqual([
      "Context", "Objective", "Style", "Tone", "Audience", "Response",
    ])
  })

  it("has a valid required part and unique keys for every framework", () => {
    for (const f of FRAMEWORK_LIST) {
      const keys = f.parts.map((p) => p.key)
      expect(keys).toContain(f.requiredPart)
      expect(new Set(keys).size).toBe(keys.length)
    }
  })

  it("matches the ids allowed by the database", () => {
    const sql = readFileSync("supabase/migrations/0021_prompt_tests_and_frameworks.sql", "utf8")
    expect(sql).toContain(`framework in (${FRAMEWORK_IDS.map((id) => `'${id}'`).join(", ")})`)
  })

  it("keeps only known, non-empty parts", () => {
    expect(cleanParts("rtf", { role: " Agent ", task: "  ", format: 3, other: "x" })).toEqual({ role: "Agent" })
    expect(cleanParts("rtf", null)).toEqual({})
  })

  it("guards ids", () => {
    expect(isFrameworkId("risen")).toBe(true)
    expect(isFrameworkId("none")).toBe(false)
    expect(isFrameworkId(undefined)).toBe(false)
  })
})

describe("readFrameworkForm", () => {
  it("returns null when no framework is chosen", () => {
    const form = new FormData()
    form.set("framework", "none")
    expect(readFrameworkForm(form)).toEqual({ selection: null })
    expect(readFrameworkForm(new FormData())).toEqual({ selection: null })
  })

  it("reads the chosen framework's parts", () => {
    const form = new FormData()
    form.set("framework", "rtf")
    form.set(partFieldName("task"), "Summarise")
    form.set(partFieldName("tone"), "ignored")
    expect(readFrameworkForm(form).selection).toEqual({ framework: "rtf", parts: { task: "Summarise" } })
  })

  it("reports a part that is too long", () => {
    const form = new FormData()
    form.set("framework", "rtf")
    form.set(partFieldName("task"), "x".repeat(4001))
    expect(readFrameworkForm(form).error).toMatch(/4000 characters/)
  })
})

describe("framework analysis", () => {
  const analysis = normalizeAnalysis({
    bestFit: "rtf",
    reason: "Short task",
    presentParts: [{ part: "Task", text: "Summarise" }, { part: "tone", text: "not an RTF part" }],
    missingParts: [{ part: "role", suggestion: "Act as an editor" }, { part: "task", suggestion: "duplicate" }],
  })

  it("accounts for every part exactly once", () => {
    expect(analysis.presentParts).toEqual({ task: "Summarise" })
    expect(analysis.missingParts).toEqual([
      { key: "role", label: "Role", suggestion: "Act as an editor" },
      { key: "format", label: "Format", suggestion: "" },
    ])
  })

  it("adds only accepted suggestions to the prompt and the stored parts", () => {
    expect(applySuggestions("Do it", analysis, new Set())).toEqual({
      promptText: "Do it",
      parts: { task: "Summarise" },
    })
    expect(applySuggestions("Do it", analysis, new Set(["role", "format"]))).toEqual({
      promptText: "Do it\n\nROLE:\nAct as an editor",
      parts: { task: "Summarise", role: "Act as an editor" },
    })
  })
})
