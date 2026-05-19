import { test, expect } from "@playwright/test";

test("glossary page displays concepts and allows searching", async ({ page }) => {
  await page.goto("/glossary");

  // Verify title
  await expect(page.locator("h1")).toContainText("TCG Developer Glossary");

  // Verify initial load has concepts (e.g., Sequencing)
  await expect(page.locator("text=Sequencing")).toBeVisible();
  await expect(page.locator("text=Prize Mapping")).toBeVisible();

  // Search for "Sequencing"
  const searchInput = page.getByPlaceholder("Search concepts, slang, or rules...");
  await searchInput.fill("Sequencing");

  // Check results
  await expect(page.locator("text=Sequencing")).toBeVisible();
  await expect(page.locator("text=Prize Mapping")).not.toBeVisible();

  // Search for slang "The Map"
  await searchInput.fill("The Map");
  await expect(page.locator("text=Prize Mapping")).toBeVisible();
  await expect(page.locator("text=Sequencing")).not.toBeVisible();
});
