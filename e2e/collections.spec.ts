import { test, expect } from "@playwright/test"
import { createPrompt } from "./helpers"

test("create a collection and add a prompt to it", async ({ page }) => {
  const { id: promptId, title: promptTitle } = await createPrompt(page, {
    titlePrefix: "E2E Collection Prompt",
  })

  const collectionName = `E2E Collection ${Date.now()}`
  await page.goto("/collections")
  await page.getByRole("button", { name: "New collection" }).click()
  await page.getByLabel("Name").fill(collectionName)
  await page.getByRole("button", { name: "Create collection" }).click()

  // createCollection redirects straight to the new collection's own detail
  // page (/collections/[id]) — not back to the /collections list.
  await expect(page).toHaveURL(/\/collections\/[0-9a-f-]{36}$/i)
  await expect(page.getByRole("heading", { name: collectionName })).toBeVisible()

  await page.goto(`/prompts/${promptId}`)
  await page.getByRole("button", { name: "Add to collection" }).click()
  await page.getByRole("menuitemcheckbox", { name: collectionName }).click()
  await expect(page.getByText(`Added to ${collectionName}`)).toBeVisible()

  await page.goto("/collections")
  await page.getByRole("link", { name: collectionName }).click()
  await expect(page.getByRole("link", { name: promptTitle })).toBeVisible()
})
