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
    yield* Effect.tryPromise({
      catch: () => undefined,
      try: async () => {
        await access(contextPath);
      },
    }).pipe(
      Effect.catchAll(() =>
        CONTEXT_BUCKET
          ? Effect.tryPromise({
              catch: (err) => new BrowserFetchError("Failed to download YouTube context from GCS", err),
              try: async () => {
                const storage = new Storage();
                const bucket = storage.bucket(CONTEXT_BUCKET);
                const [contents] = await bucket.file("contexts/youtube.json").download();
                await mkdir(path.dirname(contextPath), { recursive: true });
                await writeFile(contextPath, contents);
              },
            })
          : Effect.fail(new BrowserFetchError("YouTube context not found locally and BROWSER_CONTEXT_BUCKET not set")),
      ),
    );

    const contextData = yield* Effect.tryPromise({
      catch: (err) => new BrowserFetchError("Failed to read YouTube context", err),
      try: () => readFile(contextPath, "utf-8").then(JSON.parse),
    });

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

    const service: TranscriptService = {
      getTranscript: (videoId) =>
        Effect.tryPromise({
          catch: (cause) => {
            const msg = cause instanceof Error ? cause.message : String(cause);
            return new TranscriptFetchError(videoId, `Browser transcript fetch failed: ${msg}`, cause);
          },
          try: async () => {
            // Navigate to video page to establish session
            await page.goto(`https://www.youtube.com/watch?v=${videoId}`, {
              timeout: 30000,
              waitUntil: "domcontentloaded",
            }).catch(() => { /* ignore navigation errors */ });
            await page.waitForTimeout(3000);

            // Call InnerTube API from browser context with ANDROID client.
            // This returns valid timedtext URLs that work from the browser.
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
                if (text.startsWith("<")) return { tracks: [] };
                const data = JSON.parse(text);
                // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- safe property access
                const captions = (data as Record<string, unknown>)?.captions as Record<string, unknown> | undefined;
                if (!captions) return { tracks: [] };
                // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- safe property access
                const trackList = captions.playerCaptionsTracklistRenderer as Record<string, unknown> | undefined;
                if (!trackList) return { tracks: [] };
                // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- safe property access
                const raw = trackList.captionTracks as Record<string, unknown>[] | undefined;
                if (!Array.isArray(raw)) return { tracks: [] };
                return {
                  tracks: raw.map((t) => ({
                    baseUrl: String(t.baseUrl ?? ""),
                    languageCode: String(t.languageCode ?? ""),
                  })),
                };
              } catch {
                return { tracks: [] };
              }
            }, videoId);

            if (!result.tracks || result.tracks.length === 0) return null;

            const track = result.tracks.find((t) => t.languageCode.startsWith("en")) ?? result.tracks[0];
            if (!track?.baseUrl) return null;

            // Fetch transcript XML from browser context (same-origin, works)
            const xml = await page.evaluate(async (url: string) => {
              const res = await fetch(url);
              return res.text();
            }, track.baseUrl);

            if (!xml) return null;

            return parseTranscriptXml(xml) || null;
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
