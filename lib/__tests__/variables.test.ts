import { describe, expect, it } from "vitest"
import { detectVariables, fillVariables } from "@/lib/variables"

describe("detectVariables", () => {
  it("finds all unique {{VARIABLE}} placeholders in order", () => {
    const text = "Hello {{NAME}}, welcome to {{COMPANY_NAME}}. Again, {{NAME}}!"
    expect(detectVariables(text)).toEqual(["NAME", "COMPANY_NAME"])
  })

  it("returns an empty array when there are no placeholders", () => {
    expect(detectVariables("Just plain text.")).toEqual([])
  })

  it("finds lowercase and mixed-case placeholders, named in uppercase", () => {
    expect(detectVariables("{{lowercase}} and {{ Mixed_Case }} and {{UPPER_1}}")).toEqual([
      "LOWERCASE",
      "MIXED_CASE",
      "UPPER_1",
    ])
  })

  it("treats different cases of a name as one variable", () => {
    expect(detectVariables("{{topic}} {{TOPIC}} {{Topic}}")).toEqual(["TOPIC"])
  })

  it("ignores placeholders that contain other text", () => {
    expect(detectVariables("{{audience, e.g. managers}} {{}} {topic}")).toEqual([])
  })
})

describe("fillVariables", () => {
  it("replaces provided values", () => {
    const filled = fillVariables("Hi {{NAME}}, from {{COMPANY_NAME}}.", {
      NAME: "Amit",
      COMPANY_NAME: "Acme",
    })
    expect(filled).toBe("Hi Amit, from Acme.")
  })

  it("leaves a placeholder untouched when no value is given", () => {
    expect(fillVariables("Hi {{NAME}}.", {})).toBe("Hi {{NAME}}.")
    expect(fillVariables("Hi {{first_name}}.", {})).toBe("Hi {{first_name}}.")
  })

  it("fills every spelling of a variable from one value", () => {
    expect(fillVariables("{{topic}}, {{TOPIC}}, {{ Topic }}", { TOPIC: "Kettles" })).toBe("Kettles, Kettles, Kettles")
  })

  it("leaves a placeholder untouched when the value is blank", () => {
    const filled = fillVariables("Hi {{NAME}}.", { NAME: "   " })
    expect(filled).toBe("Hi {{NAME}}.")
  })
})
