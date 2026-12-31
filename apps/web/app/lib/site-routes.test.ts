import { readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { RouterContextProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SITE_ROUTES } from "./site-routes";

vi.mock("@pokedojo/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@pokedojo/db")>();
  const { Effect, Layer } = await import("effect");

  const queries = {
    getEdition: () => Effect.fail(new actual.EditionNotFoundError("missing")),
    listEditions: () => Effect.succeed([]),
    publishEdition: () => Effect.void,
    setPublishedAt: () => Effect.void,
    transitionEditionStatus: () => Effect.void,
    updateEditionStatus: () => Effect.void,
  };

  return {
    ...actual,
    NewsletterQueriesLive: Layer.succeed(actual.NewsletterQueries, queries),
  };
});

const { loader: sitemapLoader } = await import("~/routes/sitemap[.]xml");
const { loader: llmsLoader } = await import("~/routes/llms[.]txt");

const ROUTES_DIR = join(dirname(fileURLToPath(import.meta.url)), "../routes");

// Static routes that exist in app/routes but are intentionally not discoverable:
// account pages, the unsubscribe utility, the noindex showcase, the privacy
// notice, and authenticated workshop inbox views.
const NON_INDEXABLE_STATIC_PAGES = new Set([
  "/account",
  "/account/tracker",
  "/newsletter/unsubscribe",
  "/privacy",
  "/showcase",
  "/toolbelt/workshop/inbox",
  "/toolbelt/workshop/inbox-decklist",
]);

function matchesPattern(path: string, pattern: string): boolean {
  const pathParts = path.split("/").filter(Boolean);
  const patternParts = pattern.split("/").filter(Boolean);
  if (pathParts.length !== patternParts.length) return false;
  return patternParts.every((part, index) => part.startsWith(":") || part === pathParts[index]);
}

function routeArgs(request: Request) {
  return {
    context: new RouterContextProvider(),
    params: {},
    pattern: new URL(request.url).pathname,
    request,
    url: new URL(request.url),
  };
}

function routePathFromFile(file: string, pattern = false): null | string {
  if (!file.endsWith(".tsx") && !file.endsWith(".ts")) return null;

  const base = file.replace(/\.(tsx|ts)$/, "").replaceAll("[.]", "__DOT__");
  const segments = base.split(".");
  if (segments[segments.length - 1] === "_index") segments.pop();

  const normalized = segments
    .filter((segment) => segment !== "_index")
    .map((segment) => {
      const withoutOptOut = segment.endsWith("_") ? segment.slice(0, -1) : segment;
      const cleaned = withoutOptOut.replaceAll("__DOT__", ".");
      return pattern && cleaned.startsWith("$") ? `:${cleaned.slice(1)}` : cleaned;
    });

  return normalized.length === 0 ? "/" : `/${normalized.join("/")}`;
}

function routePatterns(): string[] {
  const patterns = new Set<string>();
  for (const file of readdirSync(ROUTES_DIR)) {
    const path = routePathFromFile(file, true);
    if (path !== null) patterns.add(path);
  }
  return [...patterns];
}

function staticPagePaths(): string[] {
  const paths = new Set<string>();
  for (const file of readdirSync(ROUTES_DIR)) {
    if (!file.endsWith(".tsx")) continue;
    const path = routePathFromFile(file);
    if (path === null || path.includes("$")) continue;
    paths.add(path);
  }
  return [...paths];
}

beforeEach(() => {
  vi.stubEnv("POKEDOJO_ENV", "prod");
  vi.stubEnv("NODE_ENV", "test");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("site route list", () => {
  it("covers every live static page route and no dead paths", () => {
    const liveStaticPages = staticPagePaths()
      .filter((path) => !NON_INDEXABLE_STATIC_PAGES.has(path))
      .sort();
    const configuredPaths = SITE_ROUTES.map((route) => route.path).sort();

    expect(configuredPaths).toEqual(liveStaticPages);

    for (const route of SITE_ROUTES) {
      if (route.path !== "/") expect(route.llms).toBeDefined();
    }
  });

  it("keeps production sitemap on live routes, includes live tools, and omits flag-off routes", async () => {
    const response = await sitemapLoader(routeArgs(new Request("https://pokedojo.pro/sitemap.xml")));
    const xml = await response.text();
    const paths = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => new URL(match[1]).pathname);
    const patterns = routePatterns();

    for (const path of paths) {
      expect(
        patterns.some((pattern) => matchesPattern(path, pattern)),
        `${path} has no route module`,
      ).toBe(true);
    }

    expect(paths).toContain("/release-notes");
    expect(paths).toContain("/toolbelt/card-search");
    expect(paths).toContain("/toolbelt/workshop");
    expect(paths).not.toContain("/dojo");
    expect(paths).not.toContain("/gyms");
    expect(paths).not.toContain("/toolbelt/deck-audit");
  });

  it("keeps production llms.txt on live routes, includes live tools, and omits flag-off routes", async () => {
    const response = await llmsLoader(routeArgs(new Request("https://pokedojo.pro/llms.txt")));
    const text = await response.text();
    const paths = [...text.matchAll(/\]\((https:\/\/pokedojo\.pro[^)]*)\)/g)].map(
      (match) => new URL(match[1]).pathname,
    );
    const patterns = routePatterns();

    for (const path of paths) {
      expect(
        patterns.some((pattern) => matchesPattern(path, pattern)),
        `${path} has no route module`,
      ).toBe(true);
    }

    expect(paths).toContain("/release-notes");
    expect(paths).toContain("/toolbelt/card-search");
    expect(paths).toContain("/toolbelt/workshop");
    expect(paths).not.toContain("/dojo");
    expect(paths).not.toContain("/gyms");
    expect(paths).not.toContain("/toolbelt/deck-audit");
    expect(text).not.toContain("## Training (The Lab)");
    expect(text).toContain("## Tools");
    expect(text).toContain("Release notes");
  });

  it("includes flag-gated routes when the dev environment enables flags", async () => {
    vi.stubEnv("POKEDOJO_ENV", "dev");
    const sitemapResponse = await sitemapLoader(
      routeArgs(new Request("https://dev.pokedojo.pro/sitemap.xml")),
    );
    const xml = await sitemapResponse.text();
    expect(xml).toContain("<loc>https://pokedojo.pro/dojo</loc>");
    expect(xml).toContain("<loc>https://pokedojo.pro/gyms</loc>");
    expect(xml).toContain("<loc>https://pokedojo.pro/toolbelt/deck-audit</loc>");

    const llmsResponse = await llmsLoader(
      routeArgs(new Request("https://dev.pokedojo.pro/llms.txt")),
    );
    const text = await llmsResponse.text();
    expect(text).toContain("https://pokedojo.pro/dojo");
    expect(text).toContain("https://pokedojo.pro/gyms");
    expect(text).toContain("https://pokedojo.pro/toolbelt/deck-audit");
    expect(text).toContain("## Training (The Lab)");
  });

  it("does not enable flag-gated routes from a dev host in production", async () => {
    const sitemapResponse = await sitemapLoader(
      routeArgs(new Request("https://dev.pokedojo.pro/sitemap.xml")),
    );
    const xml = await sitemapResponse.text();
    expect(xml).not.toContain("<loc>https://pokedojo.pro/dojo</loc>");
    expect(xml).not.toContain("<loc>https://pokedojo.pro/gyms</loc>");
    expect(xml).not.toContain("<loc>https://pokedojo.pro/toolbelt/deck-audit</loc>");
  });
});
