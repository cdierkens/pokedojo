import { Storage } from "@google-cloud/storage";
import { Context, Duration, Effect, Layer } from "effect";
/**
 * Effect service for browser-based scraping using playwright-extra + stealth.
 *
 * Imperva WAF (used by Pokemon.com) detects standard headless Chrome.
 * The stealth plugin patches dozens of browser fingerprint leaks (webdriver,
 * chrome.runtime, permissions, plugins, WebGL renderer, etc.) allowing
 * headless Chrome to pass WAF challenges without a display server.
 *
 * This means the service runs on Cloud Run with zero infrastructure changes.
 *
 * Context files (cookies/storage state) are persisted to GCS when
 * BROWSER_CONTEXT_BUCKET is set, with local filesystem as fallback for dev.
 */
import { access, mkdir, readFile, writeFile } from "node:fs/promises";
import * as path from "node:path";
import { chromium } from "playwright-extra";
import StealthPlugin from "puppeteer-extra-plugin-stealth";

chromium.use(StealthPlugin());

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

/** Time for page to fully render after navigation */
const PAGE_LOAD_WAIT_MS = 12_000;

/** Time for SPA content to hydrate after initial load */
const HYDRATION_WAIT_MS = 3000;

// --- Service Interface ---

export interface BrowserScraper {
  /** Scrape multiple URLs sequentially with respectful delays */
  readonly scrapeMultiple: (
    site: string,
    urls: readonly string[],
    options?: ScrapeOptions,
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
    options?: ScrapeOptions,
  ) => Effect.Effect<
    ScrapeResult,
    | BrowserLaunchError
    | ContextNotFoundError
    | NavigationError
    | StaleContextError
  >;
}

export interface ScrapeOptions {
  /** CSS selector to wait for after navigation (proves page content loaded past CF) */
  readonly waitForSelector?: string;
}

export const BrowserScraper = Context.GenericTag<BrowserScraper>(
  "@pokedojo/ingest/BrowserScraper",
);

// --- GCS Context Storage ---

const CONTEXT_BUCKET = process.env.BROWSER_CONTEXT_BUCKET;

function assertContextExists(
  site: string,
): Effect.Effect<string, ContextNotFoundError> {
  const ctxPath = getContextPath(site);

  // If GCS bucket is configured, download context from there
  if (CONTEXT_BUCKET) {
    return downloadContextFromGcs(site);
  }

  // Local filesystem fallback (dev mode)
  return Effect.gen(function* () {
    yield* Effect.tryPromise({
      catch: () => new ContextNotFoundError(site, ctxPath),
      try: () => access(ctxPath),
    });
    return ctxPath;
  });
}

/**
 * Download a context file from GCS to the local filesystem.
 * Returns the local path where the file was written.
 */
function downloadContextFromGcs(
  site: string,
): Effect.Effect<string, ContextNotFoundError> {
  const localPath = getContextPath(site);
  const gcsKey = `contexts/${site}.json`;
  return Effect.tryPromise({
    catch: () => new ContextNotFoundError(site, `gs://${CONTEXT_BUCKET}/${gcsKey}`),
    try: async () => {
      const storage = getGcsStorage();
       
      const bucket = storage.bucket(CONTEXT_BUCKET!);
      const [contents] = await bucket.file(gcsKey).download();
      await mkdir(path.dirname(localPath), { recursive: true });
      await writeFile(localPath, contents);
      return localPath;
    },
  });
}

/**
 * Launch stealth browser, inject cookies, navigate, extract content.
 * Uses Effect.acquireRelease to guarantee browser cleanup on all exit paths.
 */
function extractPageContent(
  url: string,
  site: string,
  contextPath: string,
  options?: ScrapeOptions,
): Effect.Effect<{ html: string; statusCode: number }, BrowserLaunchError | NavigationError | StaleContextError> {
  const acquire = Effect.tryPromise({
    catch: (err) => new BrowserLaunchError(err),
    try: () =>
      chromium.launch({
        args: [
          "--disable-blink-features=AutomationControlled",
          "--window-size=1280,800",
        ],
        channel: "chrome",
        headless: true,
      }),
  });

  const release = (browser: Awaited<ReturnType<typeof chromium.launch>>) =>
    Effect.promise(() => browser.close().catch(() => {}));

  return Effect.acquireUseRelease(
    acquire,
    (browser) =>
      Effect.gen(function* () {
        const { context, page } = yield* Effect.tryPromise({
          catch: (err) => new NavigationError(url, err),
          try: async () => {
            const ctx = await browser.newContext({
              userAgent:
                "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36",
              viewport: { height: 800, width: 1280 },
            });

            // Inject saved cookies (ignore errors — proceed without cookies if unavailable)
            const cookieData = await readFile(contextPath, "utf-8").catch(() => null);
            if (cookieData) {
              const parsed = JSON.parse(cookieData);
              if (parsed.cookies?.length) {
                await ctx.addCookies(parsed.cookies);
              }
            }

            const p = await ctx.newPage();
            return { context: ctx, page: p };
          },
        });

        yield* Effect.tryPromise({
          catch: (err) => new NavigationError(url, err),
          try: async () => {
            await page.goto(url, { timeout: 30000, waitUntil: "domcontentloaded" });

            if (options?.waitForSelector) {
              await page.waitForSelector(options.waitForSelector, { timeout: 30000 });
              await page.waitForTimeout(HYDRATION_WAIT_MS);
            } else {
              await page.waitForTimeout(PAGE_LOAD_WAIT_MS);
              await page.waitForLoadState("networkidle").catch(() => {});
            }

            // Scroll to trigger lazy loading
            await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
            await page.waitForTimeout(HYDRATION_WAIT_MS);
          },
        });

        const html = yield* Effect.tryPromise({
          catch: (err) => new NavigationError(url, err),
          try: async () => {
            const content = await page.content();

            // Save fresh cookies
            const state = await context.storageState();
            await writeFile(getContextPath(site), JSON.stringify(state, null, 2));

            return content;
          },
        });

        // Detect Imperva block (small HTML with challenge script only)
        if (html.length < 2000 && html.includes("_Incapsula_Resource")) {
          return yield* Effect.fail(new StaleContextError(site, 403));
        }

        return { html, statusCode: 200 };
      }),
    release,
  );
}

// --- Helpers ---

function getContextPath(site: string): string {
  return path.join(CONTEXTS_DIR, `${site}.json`);
}

function getGcsStorage(): Storage {
  return new Storage();
}

/**
 * Full scrape cycle: assert context → launch stealth browser → extract → upload cookies.
 */
function scrapeUrl(
  site: string,
  url: string,
  options?: ScrapeOptions,
): Effect.Effect<
  ScrapeResult,
  BrowserLaunchError | ContextNotFoundError | NavigationError | StaleContextError
> {
  return Effect.gen(function* () {
    // Context file must exist (proves user has done initial capture)
    const contextPath = yield* assertContextExists(site);

    const { html, statusCode } = yield* extractPageContent(url, site, contextPath, options);

    // Upload refreshed context to GCS for persistence across instances
    yield* uploadContextToGcs(site);

    yield* Effect.annotateCurrentSpan("scrape.contentLength", html.length);
    yield* Effect.annotateCurrentSpan("scrape.statusCode", statusCode);

    return { html, statusCode, url };
  }).pipe(
    Effect.withSpan("browserScrape", { attributes: { site, url } })
  );
}

/**
 * Upload a context file from local filesystem to GCS.
 */
function uploadContextToGcs(site: string): Effect.Effect<void, never> {
  if (!CONTEXT_BUCKET) return Effect.void;
  const localPath = getContextPath(site);
  const gcsKey = `contexts/${site}.json`;
  return Effect.tryPromise({
    catch: () => undefined,
    try: async () => {
      const storage = getGcsStorage();
      const bucket = storage.bucket(CONTEXT_BUCKET);
      await bucket.upload(localPath, { destination: gcsKey });
    },
  }).pipe(
    Effect.tapError(() =>
      Effect.sync(() => {
        // eslint-disable-next-line no-console
        console.warn(`[BrowserScraper] Failed to upload context to GCS for ${site}`);
      }),
    ),
    Effect.catchAll(() => Effect.void),
  );
}

// --- Layer ---

export const BrowserScraperLive = Layer.succeed(BrowserScraper, {
  scrapeMultiple(site, urls, options) {
    return Effect.gen(function* () {
      const results: ScrapeResult[] = [];

      for (let i = 0; i < urls.length; i++) {
        const result = yield* scrapeUrl(site, urls[i], options);
        results.push(result);

        if (i < urls.length - 1) {
          yield* Effect.sleep(Duration.millis(DELAY_BETWEEN_REQUESTS_MS));
        }
      }

      return results;
    });
  },

  scrapeWithContext(site, url, options) {
    return scrapeUrl(site, url, options);
  },
});
