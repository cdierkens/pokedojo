import { Storage } from "@google-cloud/storage";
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
 *
 * Context files (cookies/storage state) are persisted to GCS when
 * BROWSER_CONTEXT_BUCKET is set, with local filesystem as fallback for dev.
 */
import { type ChildProcess, spawn } from "node:child_process";
import { access, mkdir, writeFile } from "node:fs/promises";
import * as path from "node:path";
import { chromium } from "playwright-core";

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
      await Effect.runPromise(Effect.sleep(Duration.millis(HYDRATION_WAIT_MS)));

      const html = await page.content();

      // Save fresh cookies locally
      const state = await ctx.storageState();
      await writeFile(getContextPath(site), JSON.stringify(state, null, 2));

      // Upload refreshed context to GCS for persistence across instances
      await Effect.runPromise(uploadContextToGcs(site));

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

// --- Helpers ---

function getChromePath(): string {
  return CHROME_PATHS[process.platform] ?? CHROME_PATHS.linux;
}

function getContextPath(site: string): string {
  return path.join(CONTEXTS_DIR, `${site}.json`);
}

function getGcsStorage(): Storage {
  return new Storage();
}

/**
 * Full scrape cycle: spawn Chrome → wait → connect → extract → cleanup.
 * Uses the persistent Chrome profile created by context-capture so that
 * cookies from prior sessions are available to help pass WAF challenges.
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

    const profileDir = path.join(CONTEXTS_DIR, `.chrome-profile-${site}`);
    const { chrome } = yield* spawnChrome(url, profileDir);

    // Wait for Chrome to navigate and pass the JS challenge
    yield* Effect.sleep(Duration.millis(PAGE_LOAD_WAIT_MS));

    const { html, statusCode } = yield* extractPageContent(url, site).pipe(
      Effect.ensuring(Effect.sync(() => { chrome.kill("SIGTERM"); })),
    );

    return { html, statusCode, url };
  });
}

/**
 * Spawn a headed Chrome process positioned off-screen and wait for CDP.
 * Uses the provided profile directory (persistent across runs) to retain cookies.
 */
function spawnChrome(
  url: string,
  profileDir: string,
): Effect.Effect<{ chrome: ChildProcess }, BrowserLaunchError> {
  return Effect.tryPromise({
    catch: (err) => new BrowserLaunchError(err),
    try: async () => {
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
      await Effect.runPromise(
        Effect.async<void, Error>((resume) => {
          const cleanup = () => {
            chrome.stderr?.off("data", onData);
            chrome.off("error", onError);
          };
          const timeout = setTimeout(() => {
            cleanup();
            resume(Effect.void);
          }, 5000);
          const onData = (data: Buffer) => {
            if (data.toString().includes("DevTools listening")) {
              clearTimeout(timeout);
              cleanup();
              resume(Effect.void);
            }
          };
          const onError = (error: Error) => {
            clearTimeout(timeout);
            cleanup();
            chrome.kill("SIGTERM");
            resume(Effect.fail(error));
          };
          chrome.stderr?.on("data", onData);
          chrome.on("error", onError);
        }),
      );

      return { chrome };
    },
  });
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
