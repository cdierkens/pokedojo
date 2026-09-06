/**
 * Transcript service — uses a stealth browser with a captured YouTube context
 * to call InnerTube API and fetch transcript XML from within the browser.
 *
 * The InnerTube API with ANDROID client returns valid timedtext URLs when
 * called from within a browser context. Direct fetch from Node.js returns
 * empty responses due to YouTube's IP-based blocking.
 */
import type { Page } from "playwright-core";

import { Storage } from "@google-cloud/storage";
import { Effect } from "effect";
import { access, mkdir, readFile, writeFile } from "node:fs/promises";
import * as path from "node:path";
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
 * Create a TranscriptService backed by a stealth browser with a captured
 * YouTube context. Calls InnerTube API from the browser context, then
 * fetches transcript XML.
 */
export function makeBrowserTranscriptService(): Effect.Effect<
  { cleanup: Effect.Effect<void>; service: TranscriptService; },
  BrowserFetchError
> {
  return Effect.gen(function* () {
    const contextPath = path.resolve(
      import.meta.dirname,
      "..",
      "..",
      "data",
      "contexts",
      "youtube.json",
    );

    // Download context from GCS if local file doesn't exist
    const CONTEXT_BUCKET = process.env.BROWSER_CONTEXT_BUCKET;
    yield* Effect.logInfo("[youtube-transcript] Initializing browser transcript service").pipe(
      Effect.annotateLogs({
        contextPath,
        gcsBucket: CONTEXT_BUCKET ?? "not-configured",
      }),
    );

    yield* Effect.tryPromise({
      catch: () => undefined,
      try: async () => {
        await access(contextPath);
      },
    }).pipe(
      Effect.catchAll(() =>
        CONTEXT_BUCKET
          ? Effect.gen(function* () {
              yield* Effect.logInfo("[youtube-transcript] Context not found locally, downloading from GCS");
              yield* Effect.tryPromise({
                catch: (err) => new BrowserFetchError("Failed to download YouTube context from GCS", err),
                try: async () => {
                  const storage = new Storage();
                  const bucket = storage.bucket(CONTEXT_BUCKET);
                  const [contents] = await bucket.file("contexts/youtube.json").download();
                  await mkdir(path.dirname(contextPath), { recursive: true });
                  await writeFile(contextPath, contents);
                },
              });
              yield* Effect.logInfo("[youtube-transcript] Context downloaded from GCS");
            })
          : Effect.fail(new BrowserFetchError("YouTube context not found locally and BROWSER_CONTEXT_BUCKET not set")),
      ),
    );

    const contextData = yield* Effect.tryPromise({
      catch: (err) => new BrowserFetchError("Failed to read YouTube context", err),
      try: () => readFile(contextPath, "utf-8").then(JSON.parse),
    });

    const cookieCount = Array.isArray(contextData.cookies) ? contextData.cookies.length : 0;
    yield* Effect.logInfo("[youtube-transcript] Context loaded").pipe(
      Effect.annotateLogs({ cookieCount }),
    );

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

    yield* Effect.logInfo("[youtube-transcript] Browser launched");

    const context = yield* Effect.tryPromise({
      catch: (err) => new BrowserFetchError("Failed to create browser context", err),
      try: () =>
        browser.newContext({
          storageState: {
            cookies: contextData.cookies ?? [],
            origins: contextData.origins ?? [],
          },
          userAgent:
            "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36",
          viewport: { height: 800, width: 1280 },
        }),
    });

    const page: Page = yield* Effect.tryPromise({
      catch: (err) => new BrowserFetchError("Failed to create page", err),
      try: () => context.newPage(),
    });

    yield* Effect.logInfo("[youtube-transcript] Browser context and page created, ready for transcript requests");

    const service: TranscriptService = {
      getTranscript: (videoId) =>
        Effect.gen(function* () {
          // Navigate to video page to establish session
          yield* Effect.logDebug("[youtube-transcript] Navigating to video page").pipe(
            Effect.annotateLogs({ videoId }),
          );

          const navResult = yield* Effect.tryPromise({
            catch: (): { navStatus: number | undefined; navUrl: string } => ({ navStatus: undefined, navUrl: "unknown" }),
            try: async () => {
              const response = await page.goto(`https://www.youtube.com/watch?v=${videoId}`, {
                timeout: 30000,
                waitUntil: "domcontentloaded",
              }).catch(() => null);
              return { navStatus: response?.status(), navUrl: page.url() };
            },
          });

          yield* Effect.logDebug("[youtube-transcript] Navigation complete").pipe(
            Effect.annotateLogs({ navStatus: navResult.navStatus, navUrl: navResult.navUrl, videoId }),
          );

          yield* Effect.tryPromise({
            catch: () => undefined,
            try: () => page.waitForTimeout(3000),
          });

          // Call InnerTube API from browser context with ANDROID client.
          // This returns valid timedtext URLs that work from the browser.
          yield* Effect.logDebug("[youtube-transcript] Calling InnerTube API from browser context").pipe(
            Effect.annotateLogs({ videoId }),
          );

          const result = yield* Effect.tryPromise({
            catch: (err) => new TranscriptFetchError(videoId, `InnerTube API call failed: ${String(err)}`, err),
             
            try: () => page.evaluate(async (vid: string) => {
               
          // eslint-disable-next-line no-restricted-syntax -- navigation error handling outside Effect context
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
                const playability = (data as Record<string, unknown>)?.playabilityStatus as Record<string, unknown> | undefined;
                // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- safe property access
                const captions = (data as Record<string, unknown>)?.captions as Record<string, unknown> | undefined;
                if (!captions) return { reason: `no captions (status: ${playability?.status ?? "unknown"})`, tracks: [] };
                // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- safe property access
                const trackList = captions.playerCaptionsTracklistRenderer as Record<string, unknown> | undefined;
                if (!trackList) return { reason: "no trackList in response", tracks: [] };
                // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- safe property access
                const raw = trackList.captionTracks as Record<string, unknown>[] | undefined;
                if (!Array.isArray(raw)) return { reason: "no captionTracks array", tracks: [] };
                return {
                  tracks: raw.map((t) => ({
                    baseUrl: String(t.baseUrl ?? ""),
                    languageCode: String(t.languageCode ?? ""),
                  })),
                };
              } catch (e) {
                return { reason: String(e), tracks: [] };
              }
            }, videoId),
          });

          const trackCount = result.tracks?.length ?? 0;
          yield* Effect.logInfo("[youtube-transcript] InnerTube API response received").pipe(
            Effect.annotateLogs({
              reason: trackCount === 0 ? (result.reason ?? "unknown") : "ok",
              trackCount,
              videoId,
            }),
          );

          if (!result.tracks || result.tracks.length === 0) {
            return null;
          }

          const track = result.tracks.find((t) => t.languageCode.startsWith("en")) ?? result.tracks[0];
          if (!track?.baseUrl) {
            yield* Effect.logWarning("[youtube-transcript] No usable caption track found").pipe(
              Effect.annotateLogs({ trackCount, videoId }),
            );
            return null;
          }

          // Fetch transcript XML from browser context (same-origin, works)
          yield* Effect.logDebug("[youtube-transcript] Fetching transcript XML").pipe(
            Effect.annotateLogs({ lang: track.languageCode, videoId }),
          );

          const xml = yield* Effect.tryPromise({
            catch: (err) => new TranscriptFetchError(videoId, `XML fetch failed: ${String(err)}`, err),
            try: () => page.evaluate(async (url: string) => {
              const res = await fetch(url);
              return res.text();
            }, track.baseUrl),
          });

          if (!xml) {
            yield* Effect.logWarning("[youtube-transcript] Transcript XML was empty").pipe(
              Effect.annotateLogs({ videoId }),
            );
            return null;
          }

          const text = parseTranscriptXml(xml);

          yield* Effect.logInfo("[youtube-transcript] Transcript extracted").pipe(
            Effect.annotateLogs({
              lang: track.languageCode,
              textLength: text.length,
              videoId,
              xmlLength: xml.length,
            }),
          );

          return text || null;
        }).pipe(
          Effect.catchAll((err) =>
            Effect.logError("[youtube-transcript] Transcript fetch error").pipe(
              Effect.annotateLogs({ error: err instanceof Error ? err.message : JSON.stringify(err), videoId }),
              Effect.as(null),
            ),
          ),
        ),
    };

    const cleanup = Effect.promise(() =>
      browser.close().catch(() => {}),
    ).pipe(
      Effect.tap(() => Effect.logInfo("[youtube-transcript] Browser closed")),
      Effect.as(void 0),
    );

    return { cleanup, service };
  });
}

function parseTranscriptXml(xml: string): string {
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
  if (parts.length > 0) return parts.join(" ");

  const classicRegex = /<text start="[^"]*" dur="[^"]*">([^<]*)<\/text>/g;
  let classicMatch: null | RegExpExecArray;
  while ((classicMatch = classicRegex.exec(xml)) !== null) {
    const text = classicMatch[1].replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&apos;/g, "'").trim();
    if (text) parts.push(text);
  }
  return parts.join(" ");
}
