/**
 * Transcript fetcher — wraps `youtube-transcript` package.
 * Returns structured entries with timing data, or null when captions
 * are unavailable.
 *
 * NOTE: This service works from residential IPs but is blocked from
 * GCP data center IPs (YouTube's anti-bot protection). Transcript
 * extraction should be run as a local job.
 */
import { Effect } from "effect";
import { fetchTranscript } from "youtube-transcript";

export interface TranscriptEntry {
  /** Duration of this cue in milliseconds */
  readonly duration: number;
  readonly lang: string;
  /** Offset from video start in milliseconds */
  readonly offset: number;
  readonly text: string;
}

export interface TranscriptService {
  readonly getTranscript: (
    videoId: string,
  ) => Effect.Effect<null | readonly TranscriptEntry[], TranscriptFetchError>;
}

export class TranscriptFetchError {
  readonly _tag = "TranscriptFetchError";
  constructor(
    readonly videoId: string,
    readonly message: string,
    readonly cause?: unknown,
  ) {}
}

/** Flatten structured entries to a single text string. */
export function flattenTranscript(entries: readonly TranscriptEntry[]): string {
  return entries.map((e) => e.text).join(" ");
}

export function makeTranscriptService(): TranscriptService {
  return {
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
          const entries = await fetchTranscript(videoId);
          if (!entries || entries.length === 0) return null;
          return entries.map((e) => ({
            duration: e.duration,
            lang: e.lang ?? "en",
            offset: e.offset,
            text: e.text,
          }));
        },
      }).pipe(
        Effect.catchTag("TranscriptFetchError", (err) => {
          if (err.message === "Captions unavailable") {
            return Effect.succeed(null);
          }
          return Effect.fail(err);
        }),
      ),
  };
}
