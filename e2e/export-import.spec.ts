import { test, expect } from "@playwright/test"
import { writeFileSync } from "fs"
import { tmpdir } from "os"
import { join } from "path"
import { createPrompt } from "./helpers"

test("export a prompt as JSON", async ({ page, context }) => {
  await createPrompt(page, { titlePrefix: "E2E Export" })

  await page.getByRole("button", { name: "Export" }).click()
  await page.getByRole("menuitem", { name: "Download" }).hover()

  const downloadPromise = context.waitForEvent("download")
  await page.getByRole("menuitem", { name: "JSON (.json)" }).click()
  const download = await downloadPromise

  expect(download.suggestedFilename()).toMatch(/\.json$/)
})

test("import a prompt from a JSON file", async ({ page }) => {
  const title = `E2E Import ${Date.now()}`
  const filePath = join(tmpdir(), `e2e-import-${Date.now()}.json`)
  writeFileSync(
    filePath,
    JSON.stringify({
      prompts: [
        {
          title,
          promptText: "An imported test prompt.",
          tags: ["e2e"],
        },
      ],
    })
  )

  await page.goto("/prompts/import")
  await page.getByLabel("File").setInputFiles(filePath)
  await page.getByRole("button", { name: "Import" }).click()

  // Generous timeout: importPrompts awaits a real OpenAI embedding call server-side.
  await expect(page.getByText(/Imported 1 new prompt/)).toBeVisible({ timeout: 15_000 })

  // Full unbounded list (no ?q= search) — avoids depending on semantic-search
  // ranking/embedding timing, which isn't what this test is exercising.
  await page.goto("/prompts")
  await expect(page.getByRole("heading", { name: title })).toBeVisible()
})
