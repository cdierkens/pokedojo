import { Context, Duration, Effect, Layer } from "effect";
/**
 * Effect service for browser-based scraping using a real headed Chrome process.
 *
 * Imperva WAF (used by Pokemon.com) detects ALL automated browsers — headless
 * Chrome, Playwright Chromium, and even channel:"chrome" with CDP attached at
 * launch. The only proven bypass is:
 *
 *   1. Spawn a real Chrome subprocess (headed, off-screen)
 *   2. Let Chrome navigate and pass the JS challenge on its own
 *   3. Connect CDP AFTER the page has loaded to extract content
 *   4. Save cookies at the end to keep the session fresh
 *
 * This service implements that pattern as an Effect service.
 */
import { type ChildProcess, spawn } from "node:child_process";
import { access, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { chromium } from "playwright";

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

/** Time for Chrome to load the page and pass JS challenges */
const PAGE_LOAD_WAIT_MS = 12_000;

/** Time for SPA content to hydrate after initial load */
const HYDRATION_WAIT_MS = 3000;

const CDP_PORT = 9223;

const CHROME_PATHS: Record<string, string> = {
  darwin: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  linux: "/usr/bin/google-chrome",
  win32: "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
};

// --- Service Interface ---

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

export const BrowserScraper = Context.GenericTag<BrowserScraper>(
  "@pokedojo/ingest/BrowserScraper",
);

// --- Helpers ---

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

function cleanupChrome(
  chrome: ChildProcess,
  profileDir: string,
): Effect.Effect<void, never> {
  return Effect.sync(() => {
    chrome.kill("SIGTERM");
    rm(profileDir, { force: true, recursive: true }).catch(() => {});
  });
}

/**
 * Connect CDP to a running Chrome instance, wait for page hydration,
 * scroll to trigger lazy content, and extract the HTML.
 */
function extractPageContent(
  url: string,
  site: string,
): Effect.Effect<{ html: string; statusCode: number }, NavigationError | StaleContextError> {
  return Effect.tryPromise({
    catch: (err) => new NavigationError(url, err),
    try: async () => {
      const browser = await chromium.connectOverCDP(`http://localhost:${CDP_PORT}`);
      const ctx = browser.contexts()[0];
      const page = ctx.pages()[0];

      await page.waitForLoadState("networkidle").catch(() => {});

      // Scroll to trigger lazy loading
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await new Promise((r) => setTimeout(r, HYDRATION_WAIT_MS));

      const html = await page.content();

      // Save fresh cookies before disconnecting
      const state = await ctx.storageState();
      await writeFile(getContextPath(site), JSON.stringify(state, null, 2));

      await browser.close();
      return { html, statusCode: 200 };
    },
  }).pipe(
    Effect.flatMap(({ html, statusCode }) => {
      // Detect Imperva block (small HTML with challenge script)
      if (html.length < 2000 && html.includes("_Incapsula_Resource")) {
        return Effect.fail(new StaleContextError(site, 403));
      }
      return Effect.succeed({ html, statusCode });
    }),
  );
}

function getChromePath(): string {
  return CHROME_PATHS[process.platform] ?? CHROME_PATHS.linux;
}

function getContextPath(site: string): string {
  return path.join(CONTEXTS_DIR, `${site}.json`);
}

/**
 * Full scrape cycle: spawn Chrome → wait → connect → extract → cleanup.
 */
function scrapeUrl(
  site: string,
  url: string,
): Effect.Effect<
  ScrapeResult,
  BrowserLaunchError | ContextNotFoundError | NavigationError | StaleContextError
> {
  return Effect.gen(function* () {
    // Context file must exist (proves user has done initial capture)
    yield* assertContextExists(site);

    const { chrome, profileDir } = yield* spawnChrome(url);

    // Wait for Chrome to navigate and pass the JS challenge
    yield* Effect.sleep(Duration.millis(PAGE_LOAD_WAIT_MS));

    const { html, statusCode } = yield* extractPageContent(url, site).pipe(
      Effect.ensuring(cleanupChrome(chrome, profileDir)),
    );

    return { html, statusCode, url };
  });
}

/**
 * Spawn a headed Chrome process positioned off-screen and wait for CDP.
 * Returns the child process and a temp profile dir (caller must clean up).
 */
function spawnChrome(
  url: string,
): Effect.Effect<{ chrome: ChildProcess; profileDir: string }, BrowserLaunchError> {
  return Effect.tryPromise({
    catch: (err) => new BrowserLaunchError(err),
    try: async () => {
      const profileDir = await mkdtemp(path.join(tmpdir(), ".chrome-scrape-"));

      const chrome = spawn(getChromePath(), [
        `--remote-debugging-port=${CDP_PORT}`,
        `--user-data-dir=${profileDir}`,
        "--no-first-run",
        "--no-default-browser-check",
        "--window-position=10000,10000",
        "--window-size=1280,800",
        url,
      ], { stdio: "pipe" });

      // Wait for CDP to be ready — kill Chrome if startup fails
      await new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(() => resolve(), 5000);
        chrome.stderr?.on("data", (d: Buffer) => {
          if (d.toString().includes("DevTools listening")) {
            clearTimeout(timeout);
            resolve();
          }
        });
        chrome.on("error", (e) => {
          clearTimeout(timeout);
          chrome.kill("SIGTERM");
          rm(profileDir, { force: true, recursive: true }).catch(() => {});
          reject(e);
        });
      });

      return { chrome, profileDir };
    },
  });
}

// --- Layer ---

export const BrowserScraperLive = Layer.succeed(BrowserScraper, {
  scrapeMultiple(site, urls) {
    return Effect.gen(function* () {
      const results: ScrapeResult[] = [];

      for (let i = 0; i < urls.length; i++) {
        const result = yield* scrapeUrl(site, urls[i]);
        results.push(result);

        if (i < urls.length - 1) {
          yield* Effect.sleep(Duration.millis(DELAY_BETWEEN_REQUESTS_MS));
        }
      }

      return results;
    });
  },

  scrapeWithContext(site, url) {
    return scrapeUrl(site, url);
  },
});
