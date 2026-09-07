import { test, expect } from "@playwright/test"
import { createPrompt } from "./helpers"

test("create, edit, and archive a prompt", async ({ page }) => {
  const { title } = await createPrompt(page, { titlePrefix: "E2E Lifecycle" })

  await page.getByRole("link", { name: "Edit" }).click()
  await expect(page).toHaveURL(/\/edit$/)

  const editedTitle = `${title} (edited)`
  await page.getByLabel("Title").fill(editedTitle)
  await page.getByRole("button", { name: "Save changes" }).click()

  await expect(page).toHaveURL(/\/prompts\/[0-9a-f-]{36}$/i)
  await expect(page.getByRole("heading", { name: editedTitle })).toBeVisible()

  await page.getByRole("button", { name: "More actions" }).click()
  await page.getByRole("menuitem", { name: "Archive" }).click()
  await expect(page.getByText("Prompt archived")).toBeVisible()
})

test("search the library finds a created prompt", async ({ page }) => {
  const { title } = await createPrompt(page, {
    titlePrefix: "E2E Search",
    promptText: "A uniquely searchable haystack needle prompt.",
  })

  await page.goto("/prompts")
  await page.getByPlaceholder(/Search your prompt intelligence/).fill(title)
  await page.getByRole("button", { name: "Search", exact: true }).click()

  await expect(page.getByRole("heading", { name: title })).toBeVisible()
})

test("favorite a prompt", async ({ page }) => {
  await createPrompt(page, { titlePrefix: "E2E Favorite" })

  await page.getByRole("button", { name: "Favorite", exact: true }).click()
  await expect(page.getByRole("button", { name: "Favorited" })).toBeVisible()
})
