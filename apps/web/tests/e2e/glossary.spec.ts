import { expect, type Page, test } from "@playwright/test";

const SEARCH_PLACEHOLDER = "Search concepts, aliases, or strategic rules...";

/**
 * Typing before hydration can drop the change event, so the submitted search
 * never fires. Retry the fill and Enter submit until the URL reflects it.
 */
async function search(page: Page, query: string, expectedUrl: RegExp) {
  const input = page.getByPlaceholder(SEARCH_PLACEHOLDER);
  await expect(async () => {
    // Clear first: refilling the same value fires no change event, so a
    // retry after a dropped (pre-hydration) fill would be a no-op.
    await input.fill("");
    await input.fill(query);
    await expect(input).toBeFocused();
    await input.press("Enter");
    await page.waitForURL(expectedUrl, { timeout: 2000 });
    await expect(input).toBeFocused();
  }).toPass({ timeout: 20_000 });
}

test("glossary page displays concepts and allows searching", async ({ page }) => {
  await page.goto("/academy/glossary");

  // Verify title
  await expect(page.getByRole("heading", { name: "The Developer's Glossary." })).toBeVisible();

  // Verify initial load has concepts
  await expect(page.getByRole("heading", { name: "Sequencing" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Prize Mapping" })).toBeVisible();

  // Search for "Sequencing"
  await search(page, "Sequencing", /q=Sequencing/);

  // Check results
  await expect(page.getByRole("heading", { name: "Sequencing" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Prize Mapping" })).not.toBeVisible();

  // Search for slang "The Map"
  await search(page, "The Map", /q=The/);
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

  // Search by category name
  await search(page, "Game State", /q=Game/);

  // Should show concepts in that category
  await expect(page.getByRole("heading", { name: "Sequencing" })).toBeVisible();
});

test("glossary shows empty state when no results match", async ({ page }) => {
  await page.goto("/academy/glossary");

  await search(page, "xyznonexistent123", /[?&]q=xyznonexistent123/);

  await expect(page.getByText("No concepts found")).toBeVisible({ timeout: 10000 });
  await expect(page.getByRole("button", { name: "Clear Search" })).toBeVisible();
});
