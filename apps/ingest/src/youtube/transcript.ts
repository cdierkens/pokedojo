/**
 * Transcript fetcher — wraps `youtube-transcript` package.
 * Returns flat text or null when captions are unavailable.
 */
import { Effect } from "effect";
import { fetchTranscript } from "youtube-transcript";

// --- Errors ---

export interface TranscriptService {
  readonly getTranscript: (
    videoId: string,
  ) => Effect.Effect<null | string, TranscriptFetchError>;
}

// --- Service ---

export class TranscriptFetchError {
  readonly _tag = "TranscriptFetchError";
  constructor(
    readonly videoId: string,
    readonly message: string,
    readonly cause?: unknown,
  ) {}
}

export function makeTranscriptService(options?: {
  readonly fetch?: typeof globalThis.fetch;
}): TranscriptService {
  return {
    getTranscript: (videoId) =>
      Effect.tryPromise({
        catch: (cause) => {
          const msg = cause instanceof Error ? cause.message : String(cause);
          // youtube-transcript throws when captions are disabled/unavailable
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
            fetch: options?.fetch,
          });
          if (!entries || entries.length === 0) return null;
          return entries.map((e) => e.text).join(" ");
        },
      }).pipe(
        // Treat "captions unavailable" as null, not an error
        Effect.catchTag("TranscriptFetchError", (err) => {
          if (err.message === "Captions unavailable") {
            const underlying = err.cause instanceof Error ? err.cause.message : String(err.cause);
            return Effect.logWarning(
              `[tx-dbg] ${videoId} captions-unavailable underlying="${underlying}"`,
            ).pipe(Effect.as(null));
          }
          return Effect.fail(err);
        }),
        Effect.tap((value) =>
          value === null
            ? Effect.logWarning(`[tx-dbg] ${videoId} null-transcript`)
            : Effect.void
        ),
      ),
  };
}
