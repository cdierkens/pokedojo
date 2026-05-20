import { test, expect } from "@playwright/test";

test("landing page displays brand and waitlist form", async ({ page }) => {
  await page.goto("/");
  
  const brandLogo = page.getByRole("link", { name: /pokedojo/i });
  await expect(brandLogo).toBeVisible();

  const emailInput = page.getByPlaceholder("trainer@pokedojo.com");
  await expect(emailInput).toBeVisible();
  
  const submitButton = page.getByRole("button", { name: /join/i });
  await expect(submitButton).toBeVisible();
});
