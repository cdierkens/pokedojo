import { test, expect } from "@playwright/test";

test("landing page displays brand and waitlist form", async ({ page }) => {
  await page.goto("/");
  
  // Verify Brand Logo
  const brandLogo = page.locator("text=PokeDojo");
  await expect(brandLogo).toBeVisible();

  // Verify Waitlist Form
  const waitlistLabel = page.locator("text=Join the waitlist");
  await expect(waitlistLabel).toBeVisible();
  
  const emailInput = page.getByPlaceholder("trainer@pokedojo.com");
  await expect(emailInput).toBeVisible();
  
  const submitButton = page.getByRole("button", { name: "Notify Me" });
  await expect(submitButton).toBeVisible();

  // Test Signup Flow
  await emailInput.fill("test@pokedojo.com");
  await submitButton.click();
  
  const successMessage = page.locator("text=You're on the list!");
  await expect(successMessage).toBeVisible();
  await expect(page.locator("text=test@pokedojo.com")).toBeVisible();
});
