import type { Page } from "@playwright/test"
import { expect } from "@playwright/test"

/** Creates a prompt through the real UI and returns its id and (unique-per-run) title. */
export async function createPrompt(
  page: Page,
  opts: { titlePrefix: string; promptText?: string }
): Promise<{ id: string; title: string }> {
  const title = `${opts.titlePrefix} ${Date.now()}`

  await page.goto("/prompts/new")
  await page.getByLabel("Title").fill(title)
  await page.getByLabel("Prompt", { exact: true }).fill(opts.promptText ?? "This is a test prompt.")
  await page.getByRole("button", { name: "Create prompt" }).click()

  // Must not match /prompts/new itself — a validation failure would leave us there.
  // Generous timeout: createPrompt awaits a real OpenAI embedding call server-side.
  await expect(page).toHaveURL(/\/prompts\/[0-9a-f-]{36}$/i, { timeout: 15_000 })
  await expect(page.getByRole("heading", { name: title })).toBeVisible()

  const id = page.url().split("/prompts/")[1]
  return { id, title }
}
