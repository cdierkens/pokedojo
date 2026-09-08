/**
 * Transcript service — uses stealth Playwright Chrome to call YouTube's
 * InnerTube API from a homepage context, then fetches transcript XML.
 *
 * YouTube's InnerTube API with ANDROID client returns caption track URLs
 * when called from a homepage context. The timedtext URLs return valid
 * transcript XML when fetched from the same context.
 *
 * Key insight: calling InnerTube from a video page context returns
 * LOGIN_REQUIRED, but from the homepage it works.
 */
import type { BrowserContext, Page } from "playwright-core";

import { Storage } from "@google-cloud/storage";
import { Effect } from "effect";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import * as path from "node:path";
import { chromium } from "playwright-extra";
import StealthPlugin from "puppeteer-extra-plugin-stealth";

import type { TranscriptEntry, TranscriptService } from "./transcript.js";

import { TranscriptFetchError } from "./transcript.js";

chromium.use(StealthPlugin());

export class BrowserFetchError {
  readonly _tag = "BrowserFetchError";
  constructor(
    readonly message: string,
    readonly cause?: unknown,
  ) {}
}

export function makeBrowserTranscriptService(): Effect.Effect<
  { cleanup: Effect.Effect<void>; service: TranscriptService; },
  BrowserFetchError
> {
  return Effect.gen(function* () {
    const contextPath = path.resolve(
      import.meta.dirname, "..", "..", "data", "contexts", "youtube.json",
    );

    const CONTEXT_BUCKET = process.env.BROWSER_CONTEXT_BUCKET;
    yield* Effect.logInfo("[youtube-transcript] Initializing browser transcript service").pipe(
      Effect.annotateLogs({ contextPath, gcsBucket: CONTEXT_BUCKET ?? "not-configured" }),
    );

    if (CONTEXT_BUCKET) {
      yield* Effect.logInfo("[youtube-transcript] Downloading context from GCS");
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
    }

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
      try: () => chromium.launch({
        args: ["--disable-blink-features=AutomationControlled", "--window-size=1280,800", "--no-sandbox"],
        channel: "chrome",
        headless: true,
      }),
    });

    yield* Effect.logInfo("[youtube-transcript] Browser launched");

    const context: BrowserContext = yield* Effect.tryPromise({
      catch: (err) => new BrowserFetchError("Failed to create browser context", err),
      try: () => browser.newContext({
        storageState: {
          cookies: contextData.cookies ?? [],
          origins: contextData.origins ?? [],
        },
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36",
        viewport: { height: 800, width: 1280 },
      }),
    });

    const page: Page = yield* Effect.tryPromise({
      catch: (err) => new BrowserFetchError("Failed to create page", err),
      try: () => context.newPage(),
    });

    // Navigate to YouTube homepage — InnerTube works from homepage, not video page
    yield* Effect.tryPromise({
      catch: (err) => new BrowserFetchError("Failed to navigate to YouTube", err),
      try: () => page.goto("https://www.youtube.com/", { timeout: 30000, waitUntil: "domcontentloaded" }),
    });

    yield* Effect.tryPromise({
      catch: () => new BrowserFetchError("Failed to wait for page load"),
      try: () => page.waitForTimeout(3000),
    });

    yield* Effect.logInfo("[youtube-transcript] Browser ready for transcript requests");

    const service: TranscriptService = {
      getTranscript: (videoId) =>
        Effect.gen(function* () {
          yield* Effect.logDebug("[youtube-transcript] Calling InnerTube API").pipe(
            Effect.annotateLogs({ videoId }),
          );

          // Call InnerTube API from browser context — returns raw JSON text
          const jsonText = yield* Effect.tryPromise({
            catch: (err) => new TranscriptFetchError(videoId, `InnerTube API failed: ${String(err)}`, err),
            try: () => page.evaluate(async (vid: string) => {
              const res = await fetch(
                "https://www.youtube.com/youtubei/v1/player?prettyPrint=false",
                {
                  body: JSON.stringify({
                    context: { client: { clientName: "ANDROID", clientVersion: "20.10.38" } },
                    videoId: vid,
                  }),
                  headers: { "Content-Type": "application/json" },
                  method: "POST",
                },
              );
              return res.text();
            }, videoId),
          });

          // Parse in Node.js — safe property access via prop()
          const data: unknown = JSON.parse(jsonText);
          const rawTracks = prop(data, "captions", "playerCaptionsTracklistRenderer", "captionTracks");
          const status = prop(data, "playabilityStatus", "status");
          const tracks = Array.isArray(rawTracks) ? rawTracks : [];
          const trackCount = tracks.length;

          // Log top-level keys for debugging
          const hasRC = prop(data, "responseContext") != null;
          const hasVD = prop(data, "videoDetails") != null;

          yield* Effect.logInfo("[youtube-transcript] InnerTube response").pipe(
            Effect.annotateLogs({
              hasResponseContext: hasRC,
              hasVideoDetails: hasVD,
              reason: trackCount === 0 ? `no captions (status: ${status ?? "unknown"})` : "ok",
              trackCount,
              videoId,
            }),
          );

          if (trackCount === 0) return null;

          // Find English track or fall back to first
          const first = tracks[0];
          const enTrack = tracks.find((t) => String(prop(t, "languageCode") ?? "").startsWith("en"));
          const track = enTrack ?? first;
          const baseUrl = String(prop(track, "baseUrl") ?? "");
          const lang = String(prop(track, "languageCode") ?? "");
          if (!baseUrl) return null;

          // Fetch transcript XML from browser context (same-origin)
          const xml = yield* Effect.tryPromise({
            catch: (err) => new TranscriptFetchError(videoId, `XML fetch failed: ${String(err)}`, err),
            try: () => page.evaluate(async (url: string) => {
              const res = await fetch(url);
              return res.text();
            }, baseUrl),
          });

          if (!xml) {
            yield* Effect.logWarning("[youtube-transcript] Transcript XML was empty").pipe(
              Effect.annotateLogs({ videoId }),
            );
            return null;
          }

          const entries = parseTranscriptXml(xml);

          yield* Effect.logInfo("[youtube-transcript] Transcript extracted").pipe(
            Effect.annotateLogs({ entryCount: entries.length, lang, videoId, xmlLength: xml.length }),
          );

          return entries.length > 0 ? entries : null;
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

/** Type guard: is this a non-null object? */
function isObj(v: unknown): v is Record<string, unknown> {
  return v != null && typeof v === "object";
}

function parseTranscriptXml(xml: string): TranscriptEntry[] {
  const entries: TranscriptEntry[] = [];
  // srv3 format: <p t="1234" d="5678" ...>text</p> (t/d in ms)
  const pRegex = /<p\s+t="(\d+)"\s+d="(\d+)"[^>]*>([\s\S]*?)<\/p>/g;
  let match: null | RegExpExecArray;
  while ((match = pRegex.exec(xml)) !== null) {
    const offsetMs = Number(match[1]);
    const durationMs = Number(match[2]);
    const inner = match[3];
    let text = "";
    const sRegex = /<s[^>]*>([^<]*)<\/s>/g;
    let sMatch: null | RegExpExecArray;
    while ((sMatch = sRegex.exec(inner)) !== null) {
      text += sMatch[1];
    }
    if (!text) text = inner.replace(/<[^>]+>/g, "");
    text = text.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&apos;/g, "'").trim();
    if (text) entries.push({
      duration: durationMs,
      lang: "en",
      offset: offsetMs,
      text,
    });
  }
  if (entries.length > 0) return entries;

  // classic format: <text start="1.234" dur="5.678">text</text> (seconds)
  const classicRegex = /<text start="([^"]*)" dur="([^"]*)">([^<]*)<\/text>/g;
  let classicMatch: null | RegExpExecArray;
  while ((classicMatch = classicRegex.exec(xml)) !== null) {
    const text = classicMatch[3].replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&apos;/g, "'").trim();
    if (text) entries.push({
      duration: Math.round(Number(classicMatch[2]) * 1000),
      lang: "en",
      offset: Math.round(Number(classicMatch[1]) * 1000),
      text,
    });
  }
  return entries;
}

/** Safe nested property access on unknown objects — no type assertions. */
function prop(obj: unknown, ...keys: string[]): unknown {
  let current: unknown = obj;
  for (const key of keys) {
    if (!isObj(current)) return undefined;
    current = current[key];
  }
  return current;
}
