import { test, expect } from "@playwright/test";

test("landing page displays brand and waitlist form", async ({ page }) => {
  await page.goto("/");
  
  await expect(page.getByText("PokeDojo").first()).toBeVisible();

  const emailInput = page.getByPlaceholder("trainer@pokedojo.com");
  await expect(emailInput).toBeVisible();
  
  const submitButton = page.getByRole("button", { name: /join/i });
  await expect(submitButton).toBeVisible();
});
