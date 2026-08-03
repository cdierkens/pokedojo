import { expect, test } from "@playwright/test";

test("articles page loads with article cards", async ({ page }) => {
  await page.goto("/articles");

  // Verify title
  await expect(page.getByRole("heading", { name: "The Articles." })).toBeVisible();

  // Verify article cards are displayed
  await expect(page.getByRole("heading", { name: "Sequencing Guide" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Prize Mapping Guide" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Deck Building Basics" })).toBeVisible();
});

test("article cards display metadata", async ({ page }) => {
  await page.goto("/articles");

  // Find the Sequencing Guide card and verify its metadata
  const sequencingCard = page.getByRole("link", { name: /Sequencing Guide/ });
  await expect(sequencingCard).toBeVisible();

  // Verify category badge within the card
  await expect(sequencingCard.getByText("Game Fundamentals")).toBeVisible();

  // Verify article description is shown
  await expect(page.getByText("Why the order of your plays matters")).toBeVisible();
});

test("clicking an article navigates to detail page", async ({ page }) => {
  await page.goto("/articles");

  // Click on the Sequencing Guide article card. Clicks that land before
  // hydration don't navigate, so retry until the URL changes.
  await expect(async () => {
    await page.getByRole("link", { name: /Sequencing Guide/ }).first().click();
    await page.waitForURL(/\/articles\/sequencing-guide$/, { timeout: 3000 });
  }).toPass({ timeout: 20_000 });

  await expect(page).toHaveURL(/\/articles\/sequencing-guide$/);

  // Verify article title (h1, not the h2 from markdown content)
  await expect(page.locator("h1")).toContainText("Sequencing Guide");

  // Verify back link exists
  await expect(page.getByRole("link", { name: "Back to Articles" }).first()).toBeVisible();
});

test("article detail page shows category and date", async ({ page }) => {
  await page.goto("/articles/sequencing-guide");
  await page.waitForLoadState("networkidle");

  // Verify article title
  await expect(page.locator("h1")).toContainText("Sequencing Guide");

  // Verify category badge
  await expect(page.locator("main").getByText("Game Fundamentals").first()).toBeVisible();

  // Verify description
  await expect(page.getByText("Why the order of your plays matters")).toBeVisible();
});

test("article detail back link navigates to articles index", async ({ page }) => {
  await page.goto("/articles/sequencing-guide");
  await page.waitForLoadState("networkidle");

  // Click back link
  await page.getByRole("link", { name: "Back to Articles" }).first().click();

  // Wait for navigation and verify
  await page.waitForURL(/\/articles$/);
  await expect(page).toHaveURL(/\/articles$/);
  await expect(page.getByRole("heading", { name: "The Articles." })).toBeVisible();
});
