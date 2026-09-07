import { test, expect } from "@playwright/test"

test("browse Explore and save a gallery prompt into the library", async ({ page }) => {
  await page.goto("/explore")

  const openLink = page.getByRole("link", { name: "Open" }).first()
  await expect(openLink).toBeVisible()
  await openLink.click()
  await expect(page).toHaveURL(/\/explore\/[^/]+$/)

  const title = await page.getByRole("heading", { level: 1 }).textContent()
  expect(title).toBeTruthy()

  const saveButton = page.getByRole("button", { name: "Save to my prompts" })
  if (await saveButton.isVisible()) {
    await saveButton.click()
    await expect(page.getByText("Saved to your prompts")).toBeVisible()
  } else {
    // Already saved by a previous run of this suite — that's fine, just confirm the state.
    await expect(page.getByRole("button", { name: "Saved to your prompts" })).toBeVisible()
  }
})
