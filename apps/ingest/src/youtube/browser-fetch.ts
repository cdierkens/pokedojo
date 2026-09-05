import type { BrowserContext, Page } from "playwright-core";

/**
 * Browser-backed fetch — uses stealth Playwright Chrome to make HTTP requests
 * from within a YouTube page context. Bypasses YouTube's data center IP blocking
 * that affects the InnerTube API and HTML scraping from Cloud Run.
 */
import { Effect } from "effect";
import { chromium } from "playwright-extra";
import StealthPlugin from "puppeteer-extra-plugin-stealth";

chromium.use(StealthPlugin());

export class BrowserFetchError {
  readonly _tag = "BrowserFetchError";
  constructor(
    readonly message: string,
    readonly cause?: unknown,
  ) {}
}

/**
 * Create a fetch function backed by a stealth browser session.
 * The browser navigates to a YouTube video page first so that subsequent
 * fetch() calls from within that context carry valid cookies and fingerprint.
 *
 * Returns the fetch function and a cleanup Effect to close the browser.
 */
export function makeBrowserFetch(): Effect.Effect<
  { cleanup: Effect.Effect<void>; fetch: typeof globalThis.fetch; },
  BrowserFetchError
> {
  return Effect.gen(function* () {
    const browser = yield* Effect.tryPromise({
      catch: (err) => new BrowserFetchError("Failed to launch browser", err),
      try: () =>
        chromium.launch({
          args: [
            "--disable-blink-features=AutomationControlled",
            "--window-size=1280,800",
            "--no-sandbox",
          ],
          channel: "chrome",
          headless: true,
        }),
    });

    const context: BrowserContext = yield* Effect.tryPromise({
      catch: (err) => new BrowserFetchError("Failed to create browser context", err),
      try: () =>
        browser.newContext({
          userAgent:
            "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36",
          viewport: { height: 800, width: 1280 },
        }),
    });

    const page: Page = yield* Effect.tryPromise({
      catch: (err) => new BrowserFetchError("Failed to create page", err),
      try: () => context.newPage(),
    });

    // Navigate to YouTube to establish browser session (cookies, fingerprint)
    yield* Effect.tryPromise({
      catch: (err) => new BrowserFetchError("Failed to navigate to YouTube", err),
      try: async () => {
        await page.goto("https://www.youtube.com/watch?v=dQw4w9WgXcQ", {
          timeout: 30000,
          waitUntil: "domcontentloaded",
        });
        // Wait for page to settle and set cookies
        await page.waitForTimeout(3000);
      },
    });

    const browserFetch: typeof globalThis.fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      const method = init?.method ?? "GET";

      // Headers must be a plain object for JSON serialization across Playwright boundary
      let headers: Record<string, string> = {};
      if (init?.headers) {
        if (init.headers instanceof Headers) {
          init.headers.forEach((v, k) => { headers[k] = v; });
        } else if (Array.isArray(init.headers)) {
          for (const [k, v] of init.headers) headers[k] = v;
        } else {
          headers = { ...init.headers };
        }
      }

      const body = typeof init?.body === "string" ? init.body : null;

      const result = await page.evaluate(
        async ({ body, headers, method, url }) => {
          const res = await fetch(url, { body, headers, method });
          const responseHeaders: Record<string, string> = {};
          res.headers.forEach((v, k) => { responseHeaders[k] = v; });
          return {
            body: await res.text(),
            headers: responseHeaders,
            ok: res.ok,
            status: res.status,
            statusText: res.statusText,
          };
        },
        { body, headers, method, url },
      );

      return new Response(result.body, {
        headers: result.headers,
        status: result.status,
        statusText: result.statusText,
      });
    };

    const cleanup = Effect.promise(() =>
      browser.close().catch(() => {}),
    ).pipe(Effect.as(void 0));

    return { cleanup, fetch: browserFetch };
  });
}
