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

test("landing page shows live tools, guides, newsletter signup, and no waitlist or future Dojo copy", async ({
  page,
}) => {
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
  await expect(main.getByRole("link", { name: /^Deck Workshop\b/i })).toHaveAttribute(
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

  const signup = main.getByRole("region", { name: /Get the Dojo Dispatch/i });
  const emailInput = signup.getByLabel(/Email address/i);
  await expect(emailInput).toHaveAttribute("autocomplete", "email");
  await expect(emailInput).toHaveAttribute("name", "email");
  await expect(emailInput).toHaveAttribute("type", "email");
  await expect(signup.getByRole("button", { name: /Subscribe/i })).toBeVisible();
  await expect(signup.getByText(/weekly email/i)).toBeVisible();
  await expect(signup.getByText(/By subscribing, you confirm/i)).toBeVisible();
  await expect(signup.getByText(/Every issue includes an unsubscribe link/i)).toBeVisible();
  await expect(signup.getByText(/waitlist/i)).toHaveCount(0);

  await expect(main.getByText(/waitlist/i)).toHaveCount(0);
  await expect(main.getByText(/The Archive/i)).toHaveCount(0);
  await expect(main.getByText(/coming soon/i)).toHaveCount(0);
  await expect(main.getByText(/\bDojo\b(?!\s+Dispatch)/)).toHaveCount(0);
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

  await tabTo(page, emailInput);
  await expect(emailInput).toBeFocused();
  await expectVisibleFocusRing(emailInput);

  const subscribeButton = signup.getByRole("button", { name: /Subscribe/i });
  await tabTo(page, subscribeButton);
  await expect(subscribeButton).toBeFocused();
  await expectVisibleFocusRing(subscribeButton);

  const articleLink = main
    .getByRole("region", { name: /Latest articles/i })
    .getByRole("link")
    .first();
  await tabTo(page, articleLink);
  await expect(articleLink).toBeFocused();
  await expectVisibleFocusRing(articleLink);
});

test("links favicon assets from the document head and serves them", async ({ page, request }) => {
  await page.goto("/");

  await expect(page.locator('link[rel="icon"][href="/favicon.svg"]')).toHaveCount(1);
  await expect(page.locator('link[rel="icon"][href="/favicon-32x32.png"][sizes="32x32"]')).toHaveCount(1);
  await expect(page.locator('link[rel="icon"][href="/favicon-16x16.png"][sizes="16x16"]')).toHaveCount(1);
  await expect(page.locator('link[rel="icon"][href="/favicon.ico"]')).toHaveCount(1);
  await expect(page.locator('link[rel="apple-touch-icon"][href="/apple-touch-icon.png"][sizes="180x180"]')).toHaveCount(1);
  await expect(page.locator('link[rel="manifest"][href="/site.webmanifest"]')).toHaveCount(1);
  await expect(page.locator('meta[name="theme-color"][content="#001228"]')).toHaveCount(1);
  await expect(page.locator('link[rel="alternate"][href="/feed.xml"]')).toHaveCount(1);

  for (const path of [
    "/favicon.svg",
    "/favicon-32x32.png",
    "/favicon-16x16.png",
    "/favicon.ico",
    "/apple-touch-icon.png",
    "/icon-192.png",
    "/icon-512.png",
    "/icon-maskable-512.png",
    "/images/og-default.png",
    "/images/logo.png",
  ]) {
    const response = await request.get(path);
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"] ?? "").toMatch(/^image\//);
  }

  const manifest = await request.get("/site.webmanifest");
  expect(manifest.status()).toBe(200);
  expect(manifest.headers()["content-type"] ?? "").toMatch(/^(application\/manifest\+json|application\/json)/);
});
