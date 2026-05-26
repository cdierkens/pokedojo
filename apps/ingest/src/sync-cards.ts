import { getDb } from "@pokedojo/db";
import { tcgdexCardsSource } from "@pokedojo/ingest-framework/src/adapters/tcgdex-cards.js";
import { BatchLoaderLive } from "@pokedojo/ingest-framework/src/batch-loader.js";
import { RunTrackerLive } from "@pokedojo/ingest-framework/src/run-tracker.js";
import { runIngest } from "@pokedojo/ingest-framework/src/runner.js";
/**
 * CLI entry point for syncing card data from TCGdex to Firestore.
 * Usage: pnpm --filter=@pokedojo/ingest sync-cards
 */
import { Effect, Layer } from "effect";

const main = Effect.gen(function* () {
  const limitArg = process.argv.find((a) => a.startsWith("--limit="));
  const limit = limitArg ? parseInt(limitArg.split("=")[1], 10) || undefined : undefined;
  yield* Effect.logInfo(
    `🔄 Starting TCGdex card sync...${limit ? ` (limited to ${limit} cards)` : ""}\n`,
  );

  const source = tcgdexCardsSource();
  const result = yield* runIngest(source, {
    concurrency: 2,
    maxErrors: 20,
    maxWorkUnits: limit,
    requestDelayMs: 500,
  });

  yield* Effect.logInfo("\n✅ Sync complete!");
  yield* Effect.logInfo(`   Source: ${result.source}`);
  yield* Effect.logInfo(`   Run ID: ${result.runId}`);
  yield* Effect.logInfo(`   Cards processed: ${result.itemsProcessed}`);
  yield* Effect.logInfo(`   Cards failed: ${result.itemsFailed}`);
  if (result.errors.length > 0) {
    yield* Effect.logInfo(`   Errors (${result.errors.length}):`);
    for (const err of result.errors.slice(0, 10)) {
      yield* Effect.logInfo(`     - ${err}`);
    }
    if (result.errors.length > 10) {
      yield* Effect.logInfo(`     ... and ${result.errors.length - 10} more`);
    }
  }
});

// Wire up layers
const db = getDb();
const client = { db };
const layers = Layer.merge(
  RunTrackerLive(client),
  BatchLoaderLive(client)
);

// Run
Effect.runPromise(Effect.provide(main, layers)).catch((err) => {
  process.stderr.write(`❌ Fatal error: ${String(err)}\n`);
  process.exit(1);
});
