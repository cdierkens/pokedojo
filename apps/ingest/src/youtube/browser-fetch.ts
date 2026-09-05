/**
 * Transcript service — uses stealth Playwright Chrome to navigate to YouTube
 * video pages and call the InnerTube API from within the browser context.
 *
 * YouTube blocks InnerTube API requests from data center IPs when called
 * directly. The browser approach works because YouTube serves full pages
 * to browsers even from data center IPs.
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
 * Navigates to each video page, then calls InnerTube API from browser context.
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

    const service: TranscriptService = {
      getTranscript: (videoId) =>
        Effect.tryPromise({
          catch: (cause) => {
            const msg = cause instanceof Error ? cause.message : String(cause);
            return new TranscriptFetchError(videoId, `Browser transcript fetch failed: ${msg}`, cause);
          },
          try: async () => {
            // Navigate to video page — may get ERR_ABORTED but page still loads
            await page.goto(`https://www.youtube.com/watch?v=${videoId}`, {
              timeout: 30000,
              waitUntil: "commit",
            }).catch(() => { /* ignore navigation errors */ });
            await page.waitForTimeout(3000);

            // Call InnerTube API from browser context with ANDROID client
             
            const result = await page.evaluate(async (vid: string) => {
              // eslint-disable-next-line no-restricted-syntax -- page.evaluate runs in browser context, not Node.js
              try {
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
                const text = await res.text();
                if (text.startsWith("<")) return { reason: "HTML response", tracks: [] };
                const data = JSON.parse(text);
                // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- safe property access on API response
                const status = (data as Record<string, unknown>)?.playabilityStatus as Record<string, unknown> | undefined;
                // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- safe property access
                const captions = (data as Record<string, unknown>)?.captions as Record<string, unknown> | undefined;
                if (!captions) return { reason: `no captions (status: ${status?.status})`, tracks: [] };
                // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- safe property access
                const trackList = captions.playerCaptionsTracklistRenderer as Record<string, unknown> | undefined;
                if (!trackList) return { reason: "no trackList", tracks: [] };
                // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- safe property access
                const raw = trackList.captionTracks as Record<string, unknown>[] | undefined;
                if (!Array.isArray(raw)) return { reason: "no tracks array", tracks: [] };
                return {
                  tracks: raw.map((t) => ({
                    baseUrl: String(t.baseUrl ?? ""),
                    languageCode: String(t.languageCode ?? ""),
                  })),
                };
              } catch (e) {
                return { reason: String(e), tracks: [] };
              }
            }, videoId);

            if (!result.tracks || result.tracks.length === 0) {
              // Log reason to stderr which Cloud Logging captures
              process.stderr.write(`[tx-dbg] ${videoId} no tracks: ${result.reason ?? "unknown"}\n`);
              return null;
            }

            // Prefer English, fall back to first available
            const track = result.tracks.find((t) => t.languageCode.startsWith("en")) ?? result.tracks[0];
            if (!track?.baseUrl) {
              process.stderr.write(`[tx-dbg] ${videoId} no baseUrl: ${JSON.stringify(result.tracks)}\n`);
              return null;
            }

            // Fetch transcript XML via browser (same-origin)
            process.stderr.write(`[tx-dbg] ${videoId} fetching XML from: ${track.baseUrl.slice(0, 100)}\n`);
            const xml = await page.evaluate(async (url: string) => {
              const res = await fetch(url);
              return res.text();
            }, track.baseUrl);

            if (!xml) return null;

            // Parse srv3 XML
            const parts: string[] = [];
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
              if (!text) text = inner.replace(/<[^>]+>/g, "");
              text = text.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&apos;/g, "'").trim();
              if (text) parts.push(text);
            }
            if (parts.length === 0) {
              const classicRegex = /<text start="[^"]*" dur="[^"]*">([^<]*)<\/text>/g;
              let classicMatch: null | RegExpExecArray;
              while ((classicMatch = classicRegex.exec(xml)) !== null) {
                const text = classicMatch[1].replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&apos;/g, "'").trim();
                if (text) parts.push(text);
              }
            }
            return parts.join(" ") || null;
          },
        }).pipe(
          Effect.catchTag("TranscriptFetchError", (err) =>
            Effect.logWarning(
              `[tx-dbg] ${videoId} browser-error: ${err.message}`,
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
