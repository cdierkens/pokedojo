import { Firestore } from "@google-cloud/firestore";
import { Effect, Layer } from "effect";
/**
 * Curate job entrypoint: reads recent items from BigQuery, runs AI summarization,
 * and writes the resulting edition to Firestore.
 *
 * Usage:
 *   pnpm curate-newsletter
 *
 * Requires:
 *   - Google Cloud Application Default Credentials (ADC)
 *   - GOOGLE_GENAI_API_KEY env var (for Gemini summarization)
 */
import { randomUUID } from "node:crypto";

import type { EditionDocument } from "./editions/store.js";

import { BigQueryClientLive } from "./bigquery/client.js";
import { BigQueryReader, BigQueryReaderLive } from "./bigquery/reader.js";
import { toNewsletterItem } from "./bigquery/schema.js";
import { EditionStore, EditionStoreLive, FirestoreClient } from "./editions/store.js";
import { summarize } from "./summarize/pipeline.js";

const LOOKBACK_DAYS = 7;

const program = Effect.gen(function* () {
  const runId = randomUUID();
  const since = new Date();
  since.setDate(since.getDate() - LOOKBACK_DAYS);

  yield* Effect.logInfo(`Starting curation run: ${runId}`);
  yield* Effect.logInfo(`Querying items since: ${since.toISOString()}`);

  // Read latest items from BigQuery (deduped by source_item_id)
  const reader = yield* BigQueryReader;
  const rows = yield* reader.queryLatestPerItem({ since });
  yield* Effect.logInfo(`Read ${rows.length} unique items from BigQuery`);

  if (rows.length === 0) {
    yield* Effect.logWarning("No items found in BigQuery — skipping curation");
    return;
  }

  // Convert BQ rows to NewsletterItems for the summarize pipeline
  const items = rows.map(toNewsletterItem);

  // Run AI summarization
  const edition = yield* summarize(items);
  yield* Effect.logInfo(`Edition generated: "${edition.intro.slice(0, 60)}..."`);

  // Build edition document
  const editionDate = new Date().toISOString().slice(0, 10);
  const doc: EditionDocument = {
    generatedAt: new Date().toISOString(),
    id: editionDate,
    intro: edition.intro,
    itemCount: items.length,
    runId,
    sections: edition.sections,
    status: "draft",
  };

  // Write to Firestore
  const store = yield* EditionStore;
  yield* store.saveEdition(doc);
  yield* Effect.logInfo(`Edition saved to Firestore: ${editionDate}`);
});

// --- Run ---
const FirestoreClientLive = Layer.succeed(FirestoreClient, {
  instance: new Firestore(),
});

const runnable = program.pipe(
  Effect.provide(BigQueryReaderLive),
  Effect.provide(BigQueryClientLive),
  Effect.provide(EditionStoreLive),
  Effect.provide(FirestoreClientLive),
);

Effect.runPromise(runnable).catch((err) => {
  process.stderr.write(`Curate job failed: ${String(err)}\n`);
  process.exit(1);
});
