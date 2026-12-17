import { readFileSync } from "node:fs"
import path from "node:path"
import { inflateRawSync } from "node:zlib"
import { expect, it } from "vitest"
import { detectVariables, fillVariables as fillOnSite } from "@/lib/variables"
import { zipFiles } from "@/scripts/lib/zip.mjs"
import { fillVariables, SITE } from "../library.js"

const manifest = JSON.parse(readFileSync(path.resolve(__dirname, "../manifest.json"), "utf8"))

it("fills variables the way the website does", () => {
  const text = "Hi {{name}}, {{ NAME }} and {{City_2}}. {{EMPTY}} {{not valid}}"
  const values = { NAME: "Sam $& {{CITY_2}}", CITY_2: "Dubai", EMPTY: " " }
  expect(fillVariables(text, values)).toBe(fillOnSite(text, values))
  expect(detectVariables(text)).toEqual(["NAME", "CITY_2", "EMPTY"])
})

it("asks for access to the site it calls, and nothing else", () => {
  expect(manifest.host_permissions).toEqual([`${SITE}/*`])
  expect(manifest.permissions).toEqual(["activeTab", "scripting", "storage"])
})

it("fits the Chrome Web Store's limits", () => {
  expect(manifest.name.length).toBeLessThanOrEqual(75)
  expect(manifest.description.length).toBeLessThanOrEqual(132)
})

it("writes a zip whose files can be read back", () => {
  const zip = zipFiles([{ name: "a/b.txt", data: Buffer.from("hello hello hello") }])
  const nameLength = zip.readUInt16LE(26)
  const packed = zip.subarray(30 + nameLength, 30 + nameLength + zip.readUInt32LE(18))
  expect(zip.subarray(30, 30 + nameLength).toString()).toBe("a/b.txt")
  expect(inflateRawSync(packed).toString()).toBe("hello hello hello")
})
