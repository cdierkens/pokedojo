import { expect, type Locator, type Page, test } from "@playwright/test";

async function expectVisibleFocusRing(locator: Locator) {
  const ring = await locator.evaluate((el) => {
    const style = getComputedStyle(el);
    return { boxShadow: style.boxShadow, outlineStyle: style.outlineStyle, outlineWidth: style.outlineWidth };
  });
  expect(
    ring.boxShadow !== "none" || (ring.outlineStyle !== "none" && ring.outlineWidth !== "0px"),
  ).toBe(true);
}

async function tabTo(page: Page, locator: Locator) {
  let reached = false;
  for (let i = 0; i < 40 && !reached; i += 1) {
    await page.keyboard.press("Tab");
    reached = await locator.evaluate((el) => el === document.activeElement);
  }
  expect(reached).toBe(true);
}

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
  await tabTo(page, heroLink);
  await expect(heroLink).toBeFocused();
  await expectVisibleFocusRing(heroLink);

  const cardSearchLink = main.getByRole("link", { name: /Card Search/i });
  await tabTo(page, cardSearchLink);
  await expect(cardSearchLink).toBeFocused();
  await expectVisibleFocusRing(cardSearchLink);

  const surfaceLink = surfaces.getByRole("link", { name: /Academy/i });
  await tabTo(page, surfaceLink);
  await expect(surfaceLink).toBeFocused();
  await expectVisibleFocusRing(surfaceLink);

  const articleLink = main
    .getByRole("region", { name: /Latest articles/i })
    .getByRole("link")
    .first();
  await tabTo(page, articleLink);
  await expect(articleLink).toBeFocused();
  await expectVisibleFocusRing(articleLink);
});
