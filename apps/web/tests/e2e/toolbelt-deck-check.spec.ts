import { expect, test } from "@playwright/test";

test.describe("Deck Check", () => {
  test("checks a pasted decklist against seeded card data", async ({ page }) => {
    await page.goto("/toolbelt/deck-check");

    await expect(page.getByRole("heading", { name: "Deck Legality Check" })).toBeVisible();
    await page.getByLabel("Deck Export").fill("Pokémon: 1\n1 Slowking SCR 58");
    await page.getByRole("button", { name: "Check Legality" }).click();

    await expect(page.getByText("1 cards", { exact: true })).toBeVisible();
    await expect(page.getByText("1 legal", { exact: true })).toBeVisible();
    await expect(page.getByText(/Deck has 1 cards/)).toBeVisible();
    await expect(page.getByText("Slowking", { exact: true })).toBeVisible();
    await expect(page.getByText("SCR 58")).toBeVisible();
  });

  test("shows a malformed decklist error inline", async ({ page }) => {
    await page.goto("/toolbelt/deck-check");

    await page.getByLabel("Deck Export").fill("4 Exeggcute SVI 1");
    await page.getByRole("button", { name: "Check Legality" }).click();

    await expect(page.getByText("Unable to check deck")).toBeVisible();
    await expect(page.getByText(/Line 1/)).toBeVisible();
    await expect(page.getByText(/4 Exeggcute SVI 1/)).toBeVisible();
  });
});
