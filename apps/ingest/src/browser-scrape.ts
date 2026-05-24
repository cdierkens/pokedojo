import { Context, Duration, Effect, Layer } from "effect";
/**
 * Effect service for browser-based scraping with pre-captured contexts.
 *
 * Loads a saved Playwright storageState (cookies + localStorage) to bypass
 * WAF protections on sites like Pokemon.com and PokéBeach. Runs headless
 * for automated pipeline use.
 */
import { access } from "node:fs/promises";
import * as path from "node:path";
import {
  type Browser,
  type BrowserContext,
  chromium,
  type Page,
} from "playwright";

// --- Errors ---

export interface ScrapeResult {
  readonly html: string;
  readonly statusCode: number;
  readonly url: string;
}

export class BrowserLaunchError {
  readonly _tag = "BrowserLaunchError";
  constructor(readonly reason: unknown) {}
}

export class ContextNotFoundError {
  readonly _tag = "ContextNotFoundError";
  constructor(
    readonly site: string,
    readonly path: string,
  ) {}
}

export class NavigationError {
  readonly _tag = "NavigationError";
  constructor(
    readonly url: string,
    readonly reason: unknown,
  ) {}
}

// --- Types ---

export class StaleContextError {
  readonly _tag = "StaleContextError";
  constructor(
    readonly site: string,
    readonly statusCode: number,
  ) {}
}

// --- Constants ---

const CONTEXTS_DIR = path.resolve(
  import.meta.dirname,
  "..",
  "data",
  "contexts",
);

const DELAY_BETWEEN_REQUESTS_MS = 2000;

export interface BrowserScraper {
  /** Scrape multiple URLs sequentially with respectful delays */
  readonly scrapeMultiple: (
    site: string,
    urls: readonly string[],
  ) => Effect.Effect<
    readonly ScrapeResult[],
    | BrowserLaunchError
    | ContextNotFoundError
    | NavigationError
    | StaleContextError
  >;

  /** Scrape a single URL using a pre-captured browser context */
  readonly scrapeWithContext: (
    site: string,
    url: string,
  ) => Effect.Effect<
    ScrapeResult,
    | BrowserLaunchError
    | ContextNotFoundError
    | NavigationError
    | StaleContextError
  >;
}

// --- Service Interface ---

function getContextPath(site: string): string {
  return path.join(CONTEXTS_DIR, `${site}.json`);
}

export const BrowserScraper = Context.GenericTag<BrowserScraper>(
  "@pokedojo/ingest/BrowserScraper",
);

// --- Implementation ---

function assertContextExists(
  site: string,
): Effect.Effect<string, ContextNotFoundError> {
  const ctxPath = getContextPath(site);
  return Effect.gen(function* () {
    yield* Effect.tryPromise({
      catch: () => new ContextNotFoundError(site, ctxPath),
      try: () => access(ctxPath),
    });
    return ctxPath;
  });
}

function createContext(
  browser: Browser,
  storagePath: string,
): Effect.Effect<BrowserContext, BrowserLaunchError> {
  return Effect.tryPromise({
    catch: (err) => new BrowserLaunchError(err),
    try: () =>
      browser.newContext({
        storageState: storagePath,
        userAgent:
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      }),
  });
}

function launchBrowser(): Effect.Effect<Browser, BrowserLaunchError> {
  return Effect.tryPromise({
    catch: (err) => new BrowserLaunchError(err),
    try: () => chromium.launch({ headless: true }),
  });
}

function navigateAndCapture(
  page: Page,
  url: string,
  site: string,
): Effect.Effect<ScrapeResult, NavigationError | StaleContextError> {
  return Effect.gen(function* () {
    const response = yield* Effect.tryPromise({
      catch: (err) => new NavigationError(url, err),
      try: () => page.goto(url, { waitUntil: "networkidle" }),
    });

    const statusCode = response?.status() ?? 0;

    if (statusCode === 403 || statusCode === 429) {
      yield* Effect.fail(new StaleContextError(site, statusCode));
    }

    const html = yield* Effect.tryPromise({
      catch: (err) => new NavigationError(url, err),
      try: () => page.content(),
    });

    return { html, statusCode, url };
  });
}

// --- Layer ---

export const BrowserScraperLive = Layer.succeed(BrowserScraper, {
  scrapeMultiple(site, urls) {
    return Effect.gen(function* () {
      const ctxPath = yield* assertContextExists(site);
      const browser = yield* launchBrowser();
      const context = yield* createContext(browser, ctxPath);

      const results: ScrapeResult[] = [];

      for (const url of urls) {
        const page = yield* Effect.tryPromise({
          catch: (err) => new NavigationError(url, err),
          try: () => context.newPage(),
        });

        const result = yield* navigateAndCapture(page, url, site);
        results.push(result);

        yield* Effect.tryPromise({
          catch: (err) => new NavigationError(url, err),
          try: () => page.close(),
        });

        // Respectful delay between requests
        if (urls.indexOf(url) < urls.length - 1) {
          yield* Effect.sleep(
            Duration.millis(DELAY_BETWEEN_REQUESTS_MS),
          );
        }
      }

      // Save updated context (rotated cookies, extended expiry) to keep
      // the session looking fresh on next run
      yield* Effect.tryPromise({
        catch: (err) => new BrowserLaunchError(err),
        try: () => context.storageState({ path: ctxPath }),
      });

      yield* Effect.tryPromise({
        catch: (err) => new BrowserLaunchError(err),
        try: () => browser.close(),
      });

      return results;
    });
  },

  scrapeWithContext(site, url) {
    return Effect.gen(function* () {
      const ctxPath = yield* assertContextExists(site);
      const browser = yield* launchBrowser();
      const context = yield* createContext(browser, ctxPath);
      const page = yield* Effect.tryPromise({
        catch: (err) => new NavigationError(url, err),
        try: () => context.newPage(),
      });

      const result = yield* navigateAndCapture(page, url, site);

      // Save updated context so cookies stay fresh
      yield* Effect.tryPromise({
        catch: (err) => new BrowserLaunchError(err),
        try: () => context.storageState({ path: ctxPath }),
      });

      yield* Effect.tryPromise({
        catch: (err) => new BrowserLaunchError(err),
        try: () => browser.close(),
      });

      return result;
    });
  },
});
