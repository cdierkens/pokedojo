/**
 * Browser-backed transcript service — uses stealth Playwright Chrome to call
 * YouTube's InnerTube API from within a browser page context, then fetches
 * the transcript XML directly.
 *
 * Bypasses YouTube's data center IP blocking that affects the InnerTube API
 * and HTML scraping from Cloud Run. The ANDROID client context returns
 * caption tracks; the browser's same-origin fetch retrieves the XML.
 */
import type { BrowserContext, Page } from "playwright-core";

import { Effect } from "effect";
import { chromium } from "playwright-extra";
import StealthPlugin from "puppeteer-extra-plugin-stealth";

import type { TranscriptService } from "./transcript.js";

import { TranscriptFetchError } from "./transcript.js";

chromium.use(StealthPlugin());

export class BrowserFetchError {
  readonly _tag = "BrowserFetchError";
  constructor(
    readonly message: string,
    readonly cause?: unknown,
  ) {}
}

/**
 * Create a TranscriptService backed by a stealth browser.
 * Calls InnerTube API with ANDROID client from within the browser context,
 * then fetches transcript XML from the caption track URL.
 */
export function makeBrowserTranscriptService(): Effect.Effect<
  { cleanup: Effect.Effect<void>; service: TranscriptService; },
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
        await page.waitForTimeout(3000);
      },
    });

    const service: TranscriptService = {
      getTranscript: (videoId) =>
        Effect.tryPromise({
          catch: (cause) => {
            const msg = cause instanceof Error ? cause.message : String(cause);
            return new TranscriptFetchError(videoId, `Browser transcript fetch failed: ${msg}`, cause);
          },
          try: async () => {
            // Navigate to the video page to ensure we have a valid context
            await page.goto(`https://www.youtube.com/watch?v=${videoId}`, {
              timeout: 30000,
              waitUntil: "domcontentloaded",
            });
            await page.waitForTimeout(2000);

            // Call InnerTube API from browser context with ANDROID client.
            // This returns caption track URLs; browser fetch retrieves the XML.
            const tracks = await page.evaluate(async (vid: string) => {
              const res = await fetch(
                "https://www.youtube.com/youtubei/v1/player?prettyPrint=false",
                {
                  body: JSON.stringify({
                    context: {
                      client: {
                        clientName: "ANDROID",
                        clientVersion: "20.10.38",
                      },
                    },
                    videoId: vid,
                  }),
                  headers: { "Content-Type": "application/json" },
                  method: "POST",
                },
              );
              const data = await res.json();
              // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- safe property access on API response
              const captionTracks = (data as Record<string, unknown>)?.captions as Record<string, unknown> | undefined;
              if (!captionTracks) return [];
              // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- safe property access
              const trackList = captionTracks.playerCaptionsTracklistRenderer as Record<string, unknown> | undefined;
              if (!trackList) return [];
              // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- safe property access
              const raw = trackList.captionTracks as Record<string, unknown>[] | undefined;
              if (!Array.isArray(raw)) return [];
              return raw.map((t) => ({
                baseUrl: String(t.baseUrl ?? ""),
                languageCode: String(t.languageCode ?? ""),
              }));
            }, videoId);

            // eslint-disable-next-line no-console -- temporary debug logging
            console.log(`[tx-dbg] ${videoId} tracks=${JSON.stringify(tracks)}`);

            if (!tracks || tracks.length === 0) return null;

            // Prefer English, fall back to first available
            const track = tracks.find((t) => t.languageCode.startsWith("en")) ?? tracks[0];
            if (!track?.baseUrl) return null;

            // Fetch transcript XML via browser (same-origin, no CORS issues)
            const xml = await page.evaluate(async (url: string) => {
              const res = await fetch(url);
              return res.text();
            }, track.baseUrl);

            if (!xml) return null;

            const text = parseTranscriptXml(xml);
            return text || null;
          },
        }).pipe(
          Effect.catchTag("TranscriptFetchError", (err) =>
            Effect.logWarning(
              `[tx-dbg] ${videoId} browser-transcript-error: ${err.message}`,
            ).pipe(Effect.as(null)),
          ),
          Effect.tap((value) =>
            value === null
              ? Effect.logWarning(`[tx-dbg] ${videoId} null-transcript`)
              : Effect.void,
          ),
        ),
    };

    const cleanup = Effect.promise(() =>
      browser.close().catch(() => {}),
    ).pipe(Effect.as(void 0));

    return { cleanup, service };
  });
}

function decodeEntities(text: string): string {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)));
}

/**
 * Parse srv3 or classic transcript XML into flat text.
 */
function parseTranscriptXml(xml: string): string {
  const parts: string[] = [];

  // srv3 format: <p t="ms" d="ms"><s>word</s>...</p>
  const pRegex = /<p\s+t="\d+"\s+d="\d+"[^>]*>([\s\S]*?)<\/p>/g;
  let match: null | RegExpExecArray;
  while ((match = pRegex.exec(xml)) !== null) {
    const inner = match[1];
    let text = "";
    const sRegex = /<s[^>]*>([^<]*)<\/s>/g;
    let sMatch: null | RegExpExecArray;
    while ((sMatch = sRegex.exec(inner)) !== null) {
      text += sMatch[1];
    }
    if (!text) {
      text = inner.replace(/<[^>]+>/g, "");
    }
    text = decodeEntities(text).trim();
    if (text) parts.push(text);
  }
  if (parts.length > 0) return parts.join(" ");

  // Classic format: <text start="s" dur="s">content</text>
  const classicRegex = /<text start="[^"]*" dur="[^"]*">([^<]*)<\/text>/g;
  let classicMatch: null | RegExpExecArray;
  while ((classicMatch = classicRegex.exec(xml)) !== null) {
    const text = decodeEntities(classicMatch[1]).trim();
    if (text) parts.push(text);
  }
  return parts.join(" ");
}
