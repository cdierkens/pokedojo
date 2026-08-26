import { expect, test } from "@playwright/test";

test.describe("Account", () => {
  test("guest sees sign-in in the header and on the account page", async ({ page }) => {
    await page.goto("/");

    // Header control shows "Sign in" for an anonymous visitor.
    await expect(page.getByRole("link", { name: /sign in/i }).first()).toBeVisible({
      timeout: 15_000,
    });

    // Account page renders the guest sign-in options.
    await page.goto("/account");
    await expect(page.getByRole("heading", { name: "Account" })).toBeVisible();
    await expect(page.getByRole("button", { name: /sign in with google/i })).toBeVisible();
    await expect(page.getByLabel(/email me a sign-in link/i)).toBeVisible();
    await expect(page.getByRole("button", { name: /sign out/i })).toHaveCount(0);
  });

  test("header sign-in link navigates to the account page", async ({ page }) => {
    await page.goto("/");

    const signInLink = page.getByRole("link", { name: /sign in/i }).first();
    await expect(signInLink).toBeVisible({ timeout: 15_000 });
    await signInLink.click();

    await expect(page.getByRole("heading", { name: "Account" })).toBeVisible();
    await expect(page.getByRole("button", { name: /sign in with google/i })).toBeVisible();
  });
});
