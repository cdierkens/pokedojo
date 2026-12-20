import { expect, test } from "@playwright/test";

test("landing page shows live tools, guides, and no waitlist or Dojo copy", async ({ page }) => {
  await page.goto("/");

  await expect(page.getByText("PokeDojo").first()).toBeVisible();

  const main = page.getByRole("main");
  await expect(main).toBeVisible();

  await expect(main.getByRole("link", { name: /Explore the Toolbelt/i })).toHaveAttribute(
    "href",
    "/toolbelt",
  );
  await expect(main.getByRole("link", { name: /Start with the Academy/i })).toHaveAttribute(
    "href",
    "/academy",
  );

  await expect(main.getByRole("link", { name: /Card Search/i })).toHaveAttribute(
    "href",
    "/toolbelt/card-search",
  );
  await expect(main.getByRole("link", { name: /Deck Legality Check/i })).toHaveAttribute(
    "href",
    "/toolbelt/deck-check",
  );
  await expect(main.getByRole("link", { name: /Deck Workshop/i })).toHaveAttribute(
    "href",
    "/toolbelt/workshop",
  );

  const surfaces = main.getByRole("region", { name: /More from PokeDojo/i });
  await expect(surfaces.getByRole("link", { name: /Academy/i })).toHaveAttribute("href", "/academy");
  await expect(surfaces.getByRole("link", { name: /Articles/i })).toHaveAttribute("href", "/articles");
  await expect(surfaces.getByRole("link", { name: /Newsletter/i })).toHaveAttribute(
    "href",
    "/newsletter",
  );
  await expect(surfaces.getByRole("link", { name: /Toolbelt/i })).toHaveAttribute("href", "/toolbelt");

  await expect(main.getByText(/waitlist/i)).toHaveCount(0);
  await expect(main.getByText(/The Archive/i)).toHaveCount(0);
  await expect(main.getByText(/coming soon/i)).toHaveCount(0);
  await expect(main.getByText(/\bDojo\b/)).toHaveCount(0);
  await expect(
    main.locator('a[href="/toolbelt/deck-audit"], a[href="/dojo"], a[href="/gyms"]'),
  ).toHaveCount(0);

  const heroLink = main.getByRole("link", { name: /Explore the Toolbelt/i });
  await heroLink.focus();
  await expect(heroLink).toBeFocused();

  const cardSearchLink = main.getByRole("link", { name: /Card Search/i });
  await cardSearchLink.focus();
  await expect(cardSearchLink).toBeFocused();

  const surfaceLink = surfaces.getByRole("link", { name: /Academy/i });
  await surfaceLink.focus();
  await expect(surfaceLink).toBeFocused();

  const articleLink = main
    .getByRole("region", { name: /Latest articles/i })
    .getByRole("link")
    .first();
  await articleLink.focus();
  await expect(articleLink).toBeFocused();
});
