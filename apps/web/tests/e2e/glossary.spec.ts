import { expect, test } from "@playwright/test";

test("glossary page displays concepts and allows searching", async ({ page }) => {
  await page.goto("/academy/glossary");

  // Verify title
  await expect(page.getByRole("heading", { name: "The Developer's Glossary." })).toBeVisible();

  // Verify initial load has concepts
  await expect(page.getByRole("heading", { name: "Sequencing" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Prize Mapping" })).toBeVisible();

  // Search for "Sequencing"
  const searchInput = page.getByPlaceholder("Search concepts, aliases, or strategic rules...");
  await searchInput.fill("Sequencing");
  await page.waitForURL(/q=Sequencing/);

  // Check results
  await expect(page.getByRole("heading", { name: "Sequencing" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Prize Mapping" })).not.toBeVisible();

  // Search for slang "The Map"
  await searchInput.fill("The Map");
  await page.waitForURL(/q=The/);
  await expect(page.getByRole("heading", { name: "Prize Mapping" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Sequencing" })).not.toBeVisible();
});

test("glossary page displays concept details including categories and aliases", async ({ page }) => {
  await page.goto("/academy/glossary");

  // Verify concept sections render with categories
  const sequencingSection = page.locator("section#sequencing");
  await expect(sequencingSection).toBeVisible();
  await expect(sequencingSection.getByText("Game State")).toBeVisible();

  // Verify aliases are displayed within the sequencing section
  await expect(sequencingSection.getByText("Also known as:")).toBeVisible();
  await expect(sequencingSection.getByText("Turn Order")).toBeVisible();

  // Verify related concepts section
  await expect(sequencingSection.getByText("Related Concepts")).toBeVisible();
});

test("glossary search filters by category", async ({ page }) => {
  await page.goto("/academy/glossary");

  const searchInput = page.getByPlaceholder("Search concepts, aliases, or strategic rules...");

  // Search by category name
  await searchInput.fill("Game State");

  // Should show concepts in that category
  await expect(page.getByRole("heading", { name: "Sequencing" })).toBeVisible();
});

test("glossary shows empty state when no results match", async ({ page }) => {
  await page.goto("/academy/glossary");

  const searchInput = page.getByPlaceholder("Search concepts, aliases, or strategic rules...");
  await searchInput.fill("xyznonexistent123");

  // Search triggers loader navigation via setSearchParams — wait for it to settle
  await page.waitForURL(/[?&]q=xyznonexistent123/);
  await expect(page.getByText("No concepts found")).toBeVisible({ timeout: 10000 });
  await expect(page.getByRole("button", { name: "Clear Search" })).toBeVisible();
});
