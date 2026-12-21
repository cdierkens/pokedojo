import { Command, Options } from "@effect/cli";
import { Data, Duration, Effect, Layer, Option } from "effect";
import { randomUUID } from "node:crypto";

/**
 * `pnpm ops transcripts backfill` — Fetch missing YouTube transcripts locally.
 *
 * YouTube's InnerTube API blocks data center IPs. This command runs from
 * a residential IP to fetch transcripts for VODs that were ingested by
 * the Cloud Run pipeline but lack transcript text.
 */
import type { BigQueryDecodeError, BigQueryReadError } from "../../apps/ingest/src/bigquery/errors.js";
import type { RawItemRow } from "../../apps/ingest/src/bigquery/schema.js";
import type { BackfillSummary } from "../../apps/ingest/src/youtube/transcript-backfill.js";

import { BigQueryClient, BigQueryClientLive } from "../../apps/ingest/src/bigquery/client.js";
import { BigQueryIngest, BigQueryIngestLive } from "../../apps/ingest/src/bigquery/ingest.js";
import { makeTranscriptService, type TranscriptService } from "../../apps/ingest/src/youtube/index.js";
import {
  discoverMissingTranscripts,
  withTranscript,
} from "../../apps/ingest/src/youtube/transcript-backfill.js";

const BigQueryLayer = BigQueryIngestLive.pipe(Layer.provideMerge(BigQueryClientLive));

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
  Options.withDefault(2),
  Options.withDescription("Concurrent transcript fetches (default: 2)"),
);

const delayOption = Options.integer("delay").pipe(
  Options.withDefault(8000),
  Options.withDescription("Inter-batch delay in ms (default: 8000)"),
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

export interface TranscriptBackfillDeps {
  readonly discoverMissingTranscripts: (
    opts?: { limit?: number },
  ) => Effect.Effect<readonly RawItemRow[], BigQueryDecodeError | BigQueryReadError>;
  readonly makeTranscriptService: () => TranscriptService;
  readonly newRunId: () => string;
}

export interface TranscriptBackfillOptions {
  readonly batch: number;
  readonly concurrency: number;
  readonly delay: number;
  readonly dryRun: boolean;
  readonly json: boolean;
  readonly limit: Option.Option<number>;
}

export class TranscriptBackfillFailedError extends Data.TaggedError("TranscriptBackfillFailedError")<{
  readonly errors: readonly { readonly error: string; readonly videoId: string }[];
  readonly total: number;
}> {
  override get message(): string {
    return `Transcript backfill recorded ${String(this.errors.length)} error(s) while processing ${String(this.total)} video(s)`;
  }
}

export function formatSummary(summary: BackfillSummary): string {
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

export const runTranscriptsBackfill = (
  options: TranscriptBackfillOptions,
  deps: TranscriptBackfillDeps,
): Effect.Effect<
  void,
  BigQueryDecodeError | BigQueryReadError | TranscriptBackfillFailedError,
  BigQueryIngest
> =>
  Effect.gen(function* () {
    const { batch, concurrency, delay, dryRun, json, limit } = options;
    const limitValue = limit._tag === "Some" ? limit.value : undefined;

    yield* Effect.log("Discovering videos needing transcripts...");
    const candidates = yield* deps.discoverMissingTranscripts({ limit: limitValue });

    if (candidates.length === 0) {
      yield* Effect.log("No videos found with missing transcripts.");
      return;
    }

    yield* Effect.log(`Found ${candidates.length} videos needing transcripts.`);

    if (dryRun) {
      for (const c of candidates) {
        yield* Effect.log(`  ${c.source_item_id} — ${c.title}`);
      }
      return;
    }

    // Process in batches with controlled concurrency
    const transcript = deps.makeTranscriptService();
    const ingest = yield* BigQueryIngest;
    const runId = deps.newRunId();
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
        | { readonly chars: number; readonly row: RawItemRow; readonly unavailable: boolean; readonly videoId: string }
        | { readonly error: string; readonly videoId: string };

      const fetchedResults: readonly BatchResult[] = yield* Effect.all(
        chunk.map((candidate): Effect.Effect<BatchResult> =>
          transcript.getTranscript(candidate.source_item_id).pipe(
            Effect.either,
            Effect.map((result): BatchResult =>
              result._tag === "Left"
                ? { error: result.left.message, videoId: candidate.source_item_id }
                : {
                  chars: result.right ? result.right.reduce((n, e) => n + e.text.length, 0) : 0,
                  row: withTranscript(candidate, result.right, runId),
                  unavailable: result.right === null,
                  videoId: candidate.source_item_id,
                },
            ),
          ),
        ),
        { concurrency },
      );

      // One append per batch; a failed append marks every row in it as an error.
      const rows = fetchedResults.flatMap((r) => ("row" in r ? [r.row] : []));
      const appendError = rows.length === 0
        ? null
        : yield* ingest.appendItems(rows).pipe(
          Effect.either,
          Effect.map((result) => (result._tag === "Right" ? null : `BQ append failed: ${result.left.message}`)),
        );
      const results: readonly BatchResult[] = appendError === null
        ? fetchedResults
        : fetchedResults.map((r) => ("row" in r ? { error: appendError, videoId: r.videoId } : r));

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

    if (errors.length > 0) {
      return yield* Effect.fail(
        new TranscriptBackfillFailedError({ errors, total: candidates.length }),
      );
    }
  });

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
  (options) =>
    Effect.gen(function* () {
      const client = yield* BigQueryClient;
      yield* runTranscriptsBackfill(options, {
        discoverMissingTranscripts: (opts) =>
          discoverMissingTranscripts(opts).pipe(Effect.provideService(BigQueryClient, client)),
        makeTranscriptService,
        newRunId: () => `transcripts-backfill-${randomUUID()}`,
      });
    }).pipe(Effect.provide(BigQueryLayer)),
).pipe(
  Command.withDescription("Fetch missing YouTube transcripts from a residential IP"),
);
