/**
 * CLI script to run the glossary-refiner pipeline end-to-end (single process).
 *
 * Usage:
 *   npx tsx src/scripts/run-glossary-refiner.ts [--limit N] [--since ISO] [--dry-run]
 *
 * Options:
 *   --limit N     Process at most N items (default: 5)
 *   --since ISO   Only process items newer than this date
 *   --dry-run     Extract and aggregate terms but don't write to Firestore
 */
import { GlossaryQueriesLive } from "@pokedojo/db";
import { GlossaryQueries } from "@pokedojo/db";
import { Effect, Layer, Logger, LogLevel } from "effect";

import { BigQueryClientLive } from "../bigquery/client.js";
import { FirestoreClientLive } from "../firestore-client.js";
import { GeminiService, GeminiServiceLive } from "../summarize/gemini.js";
import { TransformerBQReaderLive } from "../transform/bq-reader-live.js";
import { aggregateExtractedTerms } from "../transform/glossary-refiner/aggregate-terms.js";
import { glossaryExtractionPass } from "../transform/glossary-refiner/pass-extraction.js";
import { glossaryRefinerPipeline } from "../transform/glossary-refiner/pipeline.js";
import { publishGlossaryTerms } from "../transform/glossary-refiner/publish.js";
import { TransformerBQReader, TransformerLLM } from "../transform/transformer-runner.js";

// --- Parse CLI args ---
const args = process.argv.slice(2);
const limitFlag = args.indexOf("--limit");
const limit = limitFlag >= 0 ? Number(args[limitFlag + 1]) : 5;
const sinceFlag = args.indexOf("--since");
const since = sinceFlag >= 0 ? args[sinceFlag + 1] : undefined;
const dryRun = args.includes("--dry-run");

// --- Build Layers ---
const TransformerLLMLive = Layer.effect(
  TransformerLLM,
  Effect.map(GeminiService, (svc) => ({ service: svc })),
);

const Layers = Layer.mergeAll(
  TransformerBQReaderLive,
  TransformerLLMLive,
  GlossaryQueriesLive,
).pipe(
  Layer.provide(FirestoreClientLive),
  Layer.provide(BigQueryClientLive),
  Layer.provide(GeminiServiceLive),
);

// --- Main ---
const program = Effect.gen(function* () {
  yield* Effect.logInfo(`🔍 Glossary Refiner — ${dryRun ? "DRY RUN" : "LIVE"} (limit=${limit}, since=${since ?? "all"})`);

  // 1. Read items from BQ
  const bqReader = yield* TransformerBQReader;
  const params = { limit, since };
  const rawItems = yield* bqReader.queryForPipeline(glossaryRefinerPipeline, params, since ?? null);

  yield* Effect.logInfo(`📦 Found ${rawItems.length} items from BQ`);

  if (rawItems.length === 0) {
    yield* Effect.logWarning("No items to process. Exiting.");
    return;
  }

  // Log content types found
  const typeCounts = new Map<string, number>();
  for (const item of rawItems) {
    typeCounts.set(item.content_type, (typeCounts.get(item.content_type) ?? 0) + 1);
  }
  yield* Effect.logInfo(`📊 Content types: ${JSON.stringify(Object.fromEntries(typeCounts))}`);

  // 2. Run extraction pass
  const llm = yield* TransformerLLM;
  const ctx = {
    llm: llm.service,
    params,
    passOutputs: {},
    runId: `glossary-refiner:${Date.now()}`,
  };

  yield* Effect.logInfo("🤖 Running LLM extraction...");
  const outputs = yield* glossaryExtractionPass.execute(
    rawItems.map((r) => ({
      content_type: r.content_type,
      metadata: r.metadata,
      source: r.source,
      source_item_id: r.source_item_id,
      title: r.title,
    })),
    ctx,
  );

  yield* Effect.logInfo(`✨ Extracted from ${outputs.length} items`);

  // 3. Aggregate
  const aggregated = aggregateExtractedTerms(outputs);
  yield* Effect.logInfo(`📝 Aggregated ${aggregated.length} unique terms:`);

  for (const term of aggregated) {
    yield* Effect.logInfo(`   • ${term.name} [${term.categories.join(",")}] freq=${term.frequency} — ${term.definition.slice(0, 80)}`);
    if (term.aliases.length > 0) {
      yield* Effect.logInfo(`     aliases: ${term.aliases.join(", ")}`);
    }
  }

  // 4. Publish (or skip in dry-run)
  if (dryRun) {
    yield* Effect.logInfo("\n🚫 DRY RUN — skipping Firestore write");
    yield* Effect.logInfo(`   Would write ${aggregated.length} terms`);
  } else {
    yield* Effect.logInfo("\n💾 Publishing to Firestore...");
    const glossary = yield* GlossaryQueries;
    const count = yield* publishGlossaryTerms(aggregated, glossary);
    yield* Effect.logInfo(`✅ Published ${count} terms to Firestore`);
  }

  yield* Effect.logInfo("\n🎉 Done!");
});

// --- Run ---
Effect.runPromise(
  program.pipe(
    Effect.provide(Layers),
    Effect.provide(Logger.pretty),
    Logger.withMinimumLogLevel(LogLevel.Debug),
    Effect.tapErrorCause((cause) =>
      Effect.sync(() => {
        process.stderr.write(`\n❌ Pipeline failed:\n${cause}\n`);
      }),
    ),
  ),
).then(
  () => process.exit(0),
  (err) => {
    process.stderr.write(`\n❌ Unhandled: ${String(err)}\n`);
    process.exit(1);
  },
);
