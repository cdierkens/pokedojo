import { expect, test } from "@playwright/test";

test.describe("Card Search", () => {
  test("shows a labeled example and opens the deterministic gust search", async ({ page }) => {
    await page.goto("/toolbelt/card-search");

    await expect(page.getByRole("heading", { name: "Example result" })).toBeVisible();
    await expect(page.getByText("Sample data, not a live result.")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Boss's Orders" })).toBeVisible();
    await page.getByRole("link", { name: "See gust cards in Standard" }).click();

    await expect(page).toHaveURL(/\/toolbelt\/card-search\?fn=gust&ruleset=standard$/);
    await expect(page.getByRole("status")).toContainText(/card/);
    await expect(page.getByRole("heading", { name: "Boss's Orders" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Filters, 1 active" })).toBeVisible();
    await expect(page.getByText("Sample data, not a live result.")).toHaveCount(0);
  });

  test("lists seeded Standard cards for a facet query", async ({ page }) => {
    await page.goto("/toolbelt/card-search?fn=gust&ruleset=standard");

    await expect(page.getByRole("heading", { name: "Card Search" })).toBeVisible();
    await expect(page.getByRole("status")).toContainText(/card/);
    await expect(page.getByRole("heading", { name: "Boss's Orders" })).toBeVisible();
    await expect(page.getByText(/★ gust/).first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Filters, 1 active" })).toBeVisible();
    await expect(page.getByRole("list", { name: "Active filters" })).toContainText("Gust");
    await expect(page).toHaveURL(/\/toolbelt\/card-search\?fn=gust&ruleset=standard$/);
  });
});
