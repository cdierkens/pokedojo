/**
 * `pnpm ops transcripts backfill` — Fetch missing YouTube transcripts locally.
 *
 * YouTube's InnerTube API blocks data center IPs. This command runs from
 * a residential IP to fetch transcripts for VODs that were ingested by
 * the Cloud Run pipeline but lack transcript text.
 */
import { Command, Options } from "@effect/cli";
import { Duration, Effect } from "effect";

import { makeTranscriptService, TranscriptFetchError } from "../../apps/ingest/src/youtube/index.js";
import {
  type BackfillSummary,
  discoverMissingTranscripts,
  UNAVAILABLE_SENTINEL,
  updateTranscript,
} from "../lib/transcript-bq.js";

// --- Options ---

const limitOption = Options.integer("limit").pipe(
  Options.withAlias("l"),
  Options.optional,
  Options.withDescription("Max videos to process per run (default: all)"),
);

const batchOption = Options.integer("batch").pipe(
  Options.withDefault(10),
  Options.withDescription("Batch size (default: 10)"),
);

const concurrencyOption = Options.integer("concurrency").pipe(
  Options.withDefault(3),
  Options.withDescription("Concurrent transcript fetches (default: 3)"),
);

const delayOption = Options.integer("delay").pipe(
  Options.withDefault(5000),
  Options.withDescription("Inter-batch delay in ms (default: 5000)"),
);

const dryRunOption = Options.boolean("dry-run").pipe(
  Options.withDefault(false),
  Options.withDescription("Show what would be fetched without fetching"),
);

const jsonOption = Options.boolean("json").pipe(
  Options.withDefault(false),
  Options.withDescription("Output JSON summary"),
);

// --- Helpers ---

function formatSummary(summary: BackfillSummary): string {
  const lines: string[] = [];
  lines.push("");
  lines.push("Summary:");
  lines.push(`  Fetched:     ${summary.fetched}`);
  lines.push(`  Unavailable: ${summary.unavailable}`);
  lines.push(`  Errors:      ${summary.errors.length}`);
  lines.push(`  Total:       ${summary.total}`);
  if (summary.errors.length > 0) {
    lines.push("");
    lines.push("Errors (will retry on next run):");
    for (const e of summary.errors.slice(0, 20)) {
      lines.push(`  ${e.videoId}: ${e.error}`);
    }
    if (summary.errors.length > 20) {
      lines.push(`  ... and ${summary.errors.length - 20} more`);
    }
  }
  return lines.join("\n");
}

// --- Command ---

export const transcriptsCommand = Command.make(
  "transcripts",
  {
    batch: batchOption,
    concurrency: concurrencyOption,
    delay: delayOption,
    dryRun: dryRunOption,
    json: jsonOption,
    limit: limitOption,
  },
  ({ batch, concurrency, delay, dryRun, json, limit }) =>
    Effect.gen(function* () {
      const limitValue = limit._tag === "Some" ? limit.value : undefined;

      yield* Effect.log("Discovering videos needing transcripts...");
      const candidates = yield* Effect.tryPromise({
        catch: (err) => new Error(`Discovery query failed: ${String(err)}`),
        try: () => discoverMissingTranscripts({ limit: limitValue }),
      });

      if (candidates.length === 0) {
        yield* Effect.log("No videos found with missing transcripts.");
        return;
      }

      yield* Effect.log(`Found ${candidates.length} videos needing transcripts.`);

      if (dryRun) {
        for (const c of candidates) {
          yield* Effect.log(`  ${c.sourceItemId} — ${c.title}`);
        }
        return;
      }

      // Process in batches with controlled concurrency
      const transcript = makeTranscriptService();
      const errors: { error: string; videoId: string; }[] = [];
      let fetched = 0;
      let unavailable = 0;

      for (let i = 0; i < candidates.length; i += batch) {
        const chunk = candidates.slice(i, i + batch);
        const batchNum = Math.floor(i / batch) + 1;
        const totalBatches = Math.ceil(candidates.length / batch);

        yield* Effect.log(`\nProcessing batch ${batchNum}/${totalBatches} (${chunk.length} videos)...`);

        // Process chunk with limited concurrency
        type BatchResult =
          | { readonly chars: number; readonly unavailable: boolean; readonly videoId: string }
          | { readonly error: string; readonly videoId: string };

        const results: readonly BatchResult[] = yield* Effect.all(
          chunk.map((candidate): Effect.Effect<BatchResult, never, never> =>
            Effect.gen(function* () {
              const text: null | string = yield* Effect.tryPromise({
                catch: (err: unknown) =>
                  err instanceof TranscriptFetchError
                    ? err
                    : new TranscriptFetchError(candidate.sourceItemId, String(err)),
                try: () =>
                  Effect.runPromise(transcript.getTranscript(candidate.sourceItemId)),
              });

              const valueToWrite = text ?? UNAVAILABLE_SENTINEL;
              yield* Effect.tryPromise({
                catch: (err) => new Error(`BQ update failed: ${String(err)}`),
                try: () => updateTranscript(candidate.sourceItemId, valueToWrite),
              });

              return {
                chars: text?.length ?? 0,
                unavailable: text === null,
                videoId: candidate.sourceItemId,
              };
            }).pipe(
              Effect.either,
              Effect.map(
                (either): BatchResult =>
                  either._tag === "Left"
                    ? { error: either.left.message, videoId: candidate.sourceItemId }
                    : either.right,
              ),
            ),
          ),
          { concurrency },
        );

        // Tally results
        for (const r of results) {
          if ("error" in r) {
            errors.push({ error: r.error, videoId: r.videoId });
            yield* Effect.log(`  ✗ ${r.videoId} — error: ${r.error}`);
          } else if (r.unavailable) {
            unavailable++;
            yield* Effect.log(`  ○ ${r.videoId} — no captions (sentinel written)`);
          } else {
            fetched++;
            yield* Effect.log(`  ✓ ${r.videoId} — fetched (${r.chars} chars)`);
          }
        }

        // Inter-batch delay (skip after last batch)
        if (i + batch < candidates.length) {
          yield* Effect.sleep(Duration.millis(delay));
        }
      }

      const summary: BackfillSummary = {
        errors,
        fetched,
        total: candidates.length,
        unavailable,
      };

      if (json) {
        yield* Effect.sync(() => console.log(JSON.stringify(summary, null, 2)));
      } else {
        yield* Effect.log(formatSummary(summary));
      }
    }),
).pipe(
  Command.withDescription("Fetch missing YouTube transcripts from a residential IP"),
);
