import { test, expect } from "@playwright/test"

test("run the prompt tester against a prompt", async ({ page }) => {
  await page.goto("/prompt-tester")

  await page.getByLabel("Prompt to test").fill("Reply with the single word: OK")

  // Sonnet is checked by default — swap to Haiku, the cheapest model, to keep this smoke test's real API cost negligible.
  await page.getByLabel("Claude Sonnet 5.5").uncheck()
  await page.getByLabel("Claude Haiku 5.5").check()

  await page.getByRole("button", { name: "Run test" }).click()
  await expect(page.getByRole("heading", { name: "Results" })).toBeVisible({ timeout: 30_000 })
})
