/**
 * Transcript service — wraps youtube-transcript with a custom fetch that
 * adds the ANDROID User-Agent header required by YouTube's InnerTube API.
 *
 * YouTube blocks InnerTube API requests from data center IPs unless the
 * request appears to come from the Android YouTube app.
 */
import { Effect } from "effect";
import { fetchTranscript } from "youtube-transcript";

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
 * Create a TranscriptService that uses youtube-transcript with a custom
 * fetch function that adds the ANDROID User-Agent header.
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
          if (
            msg.includes("disabled") ||
            msg.includes("not available") ||
            msg.includes("Could not get the transcript")
          ) {
            return new TranscriptFetchError(videoId, "Captions unavailable", cause);
          }
          return new TranscriptFetchError(videoId, `Transcript fetch failed: ${msg}`, cause);
        },
        try: async () => {
          const entries = await fetchTranscript(videoId, {
            fetch: androidFetch,
          });
          if (!entries || entries.length === 0) return null;
          return entries.map((e) => e.text).join(" ");
        },
      }).pipe(
        Effect.catchTag("TranscriptFetchError", (err) => {
          if (err.message === "Captions unavailable") {
            return Effect.logWarning(
              `[tx-dbg] ${videoId} captions-unavailable`,
            ).pipe(Effect.as(null));
          }
          return Effect.logWarning(
            `[tx-dbg] ${videoId} transcript-error: ${err.message}`,
          ).pipe(Effect.as(null));
        }),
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

/**
 * Custom fetch that adds the ANDROID YouTube User-Agent header.
 * The youtube-transcript package uses this for the InnerTube API call.
 */
async function androidFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;

  // Merge headers with the ANDROID UA
  const headers: Record<string, string> = {
    "User-Agent": "com.google.android.youtube/20.10.38 (Linux; U; Android 14)",
  };
  if (init?.headers) {
    if (init.headers instanceof Headers) {
      init.headers.forEach((v, k) => { headers[k] = v; });
    } else if (Array.isArray(init.headers)) {
      for (const [k, v] of init.headers) headers[k] = v;
    } else {
      Object.assign(headers, init.headers);
    }
  }

  return fetch(url, { ...init, headers });
}
