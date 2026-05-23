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
  console.log(`🔄 Starting TCGdex card sync...${limit ? ` (limited to ${limit} cards)` : ""}\n`);

  const source = tcgdexCardsSource();
  const result = yield* runIngest(source, {
    concurrency: 2,
    maxErrors: 20,
    maxWorkUnits: limit,
    requestDelayMs: 500,
  });

  console.log("\n✅ Sync complete!");
  console.log(`   Source: ${result.source}`);
  console.log(`   Run ID: ${result.runId}`);
  console.log(`   Cards processed: ${result.itemsProcessed}`);
  console.log(`   Cards failed: ${result.itemsFailed}`);
  if (result.errors.length > 0) {
    console.log(`   Errors (${result.errors.length}):`);
    for (const err of result.errors.slice(0, 10)) {
      console.log(`     - ${err}`);
    }
    if (result.errors.length > 10) {
      console.log(`     ... and ${result.errors.length - 10} more`);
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
  console.error("❌ Fatal error:", err);
  process.exit(1);
});
