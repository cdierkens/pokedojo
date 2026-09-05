/**
 * Transcript service — calls YouTube's InnerTube API directly from Node.js
 * to get caption track URLs, then fetches transcript XML.
 *
 * The InnerTube API with ANDROID client returns caption tracks when called
 * with the correct User-Agent. This bypasses the youtube-transcript package
 * which was being blocked from data center IPs.
 */
import { Effect } from "effect";

import type { TranscriptService } from "./transcript.js";

import { TranscriptFetchError } from "./transcript.js";

export class BrowserFetchError {
  readonly _tag = "BrowserFetchError";
  constructor(
    readonly message: string,
    readonly cause?: unknown,
  ) {}
}

/**
 * Create a TranscriptService that calls InnerTube API directly from Node.js.
 * No browser needed — the API works from data center IPs with the ANDROID client.
 */
export function makeBrowserTranscriptService(): Effect.Effect<
  { cleanup: Effect.Effect<void>; service: TranscriptService; },
  BrowserFetchError
> {
  const service: TranscriptService = {
    getTranscript: (videoId) =>
      Effect.tryPromise({
        catch: (cause) => {
          const msg = cause instanceof Error ? cause.message : String(cause);
          return new TranscriptFetchError(videoId, `InnerTube transcript fetch failed: ${msg}`, cause);
        },
        try: async () => {
          // Call InnerTube API with ANDROID client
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
                videoId,
              }),
              headers: {
                "Content-Type": "application/json",
                "User-Agent": "com.google.android.youtube/20.10.38 (Linux; U; Android 14)",
              },
              method: "POST",
            },
          );

          // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- safe property access on API response
          const data = await res.json() as Record<string, unknown>;
          // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- safe property access
          const captions = data?.captions as Record<string, unknown> | undefined;
          if (!captions) return null;
          // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- safe property access
          const trackList = captions.playerCaptionsTracklistRenderer as Record<string, unknown> | undefined;
          if (!trackList) return null;
          // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- safe property access
          const raw = trackList.captionTracks as Record<string, unknown>[] | undefined;
          if (!Array.isArray(raw) || raw.length === 0) return null;

          // Prefer English, fall back to first available
          const track = raw.find((t) => String(t.languageCode ?? "").startsWith("en")) ?? raw[0];
          const trackUrl = String(track.baseUrl ?? "");
          if (!trackUrl) return null;

          // Fetch transcript XML
          const xmlRes = await fetch(trackUrl);
          const xml = await xmlRes.text();
          if (!xml) return null;

          const text = parseTranscriptXml(xml);
          return text || null;
        },
      }).pipe(
        Effect.catchTag("TranscriptFetchError", (err) =>
          Effect.logWarning(
            `[tx-dbg] ${videoId} innertube-error: ${err.message}`,
          ).pipe(Effect.as(null)),
        ),
        Effect.tap((value) =>
          value === null
            ? Effect.logWarning(`[tx-dbg] ${videoId} null-transcript`)
            : Effect.void,
        ),
      ),
  };

  const cleanup = Effect.void;

  return Effect.succeed({ cleanup, service });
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
