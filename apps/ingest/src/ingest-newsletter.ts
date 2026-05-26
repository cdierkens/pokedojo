import { Effect } from "effect";
/**
 * Ingest job entrypoint: collects items from all adapters and writes to BigQuery.
 *
 * Usage:
 *   pnpm ingest-newsletter
 *
 * Requires:
 *   - Google Cloud Application Default Credentials (ADC)
 *   - REDDIT_CLIENT_ID / REDDIT_CLIENT_SECRET env vars (for Reddit adapter)
 *   - YOUTUBE_API_KEY env var (for YouTube adapter)
 */
import { randomUUID } from "node:crypto";

import { collectAll } from "./adapters/collect.js";
import { BigQueryClientLive } from "./bigquery/client.js";
import { BigQueryIngest, BigQueryIngestLive } from "./bigquery/ingest.js";
import { toRawItemRow } from "./bigquery/schema.js";

const program = Effect.gen(function* () {
  const runId = randomUUID();
  yield* Effect.logInfo(`Starting ingest run: ${runId}`);

  // Collect from all adapters
  const items = yield* collectAll();
  yield* Effect.logInfo(`Collected ${items.length} items from adapters`);

  if (items.length === 0) {
    yield* Effect.logWarning("No items collected — skipping BigQuery write");
    return;
  }

  // Convert to BigQuery rows
  const rows = items.map((item) => toRawItemRow(item, runId));
  yield* Effect.logInfo(`Converted ${rows.length} rows for BigQuery`);

  // Write to BigQuery
  const ingest = yield* BigQueryIngest;
  const result = yield* ingest.loadItems(rows, runId);
  yield* Effect.logInfo(
    `Ingest complete: ${result.insertedCount} inserted, ${result.skippedCount} skipped (dedup)`,
  );
});

// --- Run ---
const runnable = program.pipe(
  Effect.provide(BigQueryIngestLive),
  Effect.provide(BigQueryClientLive),
);

Effect.runPromise(runnable).catch((err) => {
  process.stderr.write(`Ingest job failed: ${String(err)}\n`);
  process.exit(1);
});
