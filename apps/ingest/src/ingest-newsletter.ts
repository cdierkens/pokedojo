import { Effect, Layer } from "effect";
/**
 * Ingest job entrypoint: collects items from all adapters and writes to BigQuery.
 *
 * Usage:
 *   pnpm ingest-newsletter              # full run (writes to BigQuery)
 *   pnpm ingest-newsletter --dry-run    # collect + validate only (no writes)
 *
 * Requires:
 *   - Google Cloud Application Default Credentials (ADC) [unless --dry-run]
 *   - REDDIT_CLIENT_ID / REDDIT_CLIENT_SECRET env vars (for Reddit adapter)
 *   - YOUTUBE_API_KEY env var (for YouTube adapter)
 */
import { randomUUID } from "node:crypto";

import { collectAll } from "./adapters/collect.js";
import { BigQueryClientLive } from "./bigquery/client.js";
import { BigQueryIngest, BigQueryIngestLive } from "./bigquery/ingest.js";
import { toRawItemRow } from "./bigquery/schema.js";

const isDryRun = process.argv.includes("--dry-run");

const program = Effect.gen(function* () {
  const runId = randomUUID();
  yield* Effect.logInfo(`Starting ingest run: ${runId}${isDryRun ? " [DRY RUN]" : ""}`);

  // Collect from all adapters
  const items = yield* collectAll();
  yield* Effect.logInfo(`Collected ${items.length} items from adapters`);

  if (items.length === 0) {
    yield* Effect.logWarning("No items collected — skipping BigQuery write");
    return;
  }

  // Convert to BigQuery rows
  const rows = items.map((item) => {
    const contentType = item.category === "tournament-results" ? "tournament_result" as const : "article" as const;
    return toRawItemRow(item, runId, contentType);
  });
  yield* Effect.logInfo(`Converted ${rows.length} rows for BigQuery`);

  if (isDryRun) {
    // Print summary by source
    const bySrc = new Map<string, number>();
    for (const row of rows) {
      bySrc.set(row.source, (bySrc.get(row.source) ?? 0) + 1);
    }
    yield* Effect.logInfo("--- DRY RUN SUMMARY ---");
    for (const [source, count] of bySrc.entries()) {
      yield* Effect.logInfo(`  ${source}: ${count} items`);
    }
    yield* Effect.logInfo(`  Total: ${rows.length} items would be written`);

    // Print first 3 items as sample
    yield* Effect.logInfo("--- SAMPLE ITEMS ---");
    for (const row of rows.slice(0, 3)) {
      yield* Effect.logInfo(
        `  [${row.source}] ${row.title.slice(0, 80)} (${row.category})`,
      );
    }
    return;
  }

  // Write to BigQuery
  const ingest = yield* BigQueryIngest;
  const result = yield* ingest.appendItems(rows);
  yield* Effect.logInfo(
    `Ingest complete: ${result.appendedCount} appended, ${result.collapsedCount} collapsed (duplicate identity)`,
  );
});

// --- Run ---
const runnable = program.pipe(
  Effect.provide(BigQueryIngestLive.pipe(Layer.provide(BigQueryClientLive))),
);

Effect.runPromise(runnable).catch((err) => {
  process.stderr.write(`Ingest job failed: ${String(err)}\n`);
  process.exit(1);
});
