/* eslint-disable no-console, no-restricted-syntax */
/**
 * E2E test script for Limitless Meta source.
 * Exercises discover + work against the real limitlesstcg.com and BigQuery.
 *
 * Usage:
 *   tsx src/scripts/test-limitless-meta-e2e.ts [--dry-run] [--verbose]
 *
 * Flags:
 *   --dry-run  Skip BQ write, just print what would be inserted
 *   --verbose  Show full metadata for each archetype
 *
 * Prerequisites:
 *   - GCP credentials (for BigQuery writes unless --dry-run)
 */
import { BigQuery } from "@google-cloud/bigquery";
import { Effect, Layer } from "effect";

import { BigQueryClient } from "../bigquery/client.js";
import { BigQueryIngest, BigQueryIngestLive } from "../bigquery/ingest.js";
import { makeLimitlessMetaSource } from "../sources/limitless-meta-source.js";

const dryRun = process.argv.includes("--dry-run");
const verbose = process.argv.includes("--verbose");

async function main() {
  console.log(`\n=== Limitless Meta E2E Test ${dryRun ? "(DRY RUN)" : ""} ===\n`);

  // Build bqIngest — in dry-run mode, mock it
  let bqIngest: BigQueryIngest;
  if (dryRun) {
    bqIngest = {
      loadItems: (rows) => {
        console.log(`[DRY RUN] Would insert ${rows.length} rows to BigQuery`);
        for (const row of rows) {
          const meta = row.metadata as Record<string, unknown>; // eslint-disable-line @typescript-eslint/consistent-type-assertions -- e2e script
          console.log(`  - #${meta.rank} ${row.title}: ${meta.share_pct}% (${meta.points} pts)`);
        }
        return Effect.succeed({ insertedCount: rows.length, skippedCount: 0 });
      },
      mergeItems: (rows) => {
        console.log(`[DRY RUN] Would merge ${rows.length} rows`);
        return Effect.succeed({ mergedCount: rows.length });
      },
    };
  } else {
    const bq = new BigQuery();
    const layer = Layer.succeed(BigQueryClient, { client: bq });
    bqIngest = await Effect.runPromise(
      BigQueryIngest.pipe(Effect.provide(BigQueryIngestLive), Effect.provide(layer)),
    );
  }

  const source = makeLimitlessMetaSource({ bqIngest });
  const runId = `e2e-limitless-meta-${Date.now()}`;

  // --- Discover ---
  console.log("Discovering meta archetypes...\n");
  const units = await Effect.runPromise(
    source.discover({ lastRun: null, params: {} }),
  );
  console.log(`Found ${units.length} archetypes\n`);

  if (units.length === 0) {
    console.error("ERROR: No archetypes discovered!");
    process.exit(1);
  }

  // Print summary
  for (const unit of units) {
    const meta = unit.metadata as Record<string, unknown>; // eslint-disable-line @typescript-eslint/consistent-type-assertions -- e2e script
    const line = `  #${meta.rank} ${meta.name} — ${meta.sharePct}% (${meta.points} pts)`;
    console.log(line);
    if (verbose) {
      console.log(`       Icons: ${(meta.pokemonIcons as string[]).join(", ")}`); // eslint-disable-line @typescript-eslint/consistent-type-assertions -- e2e script
      console.log(`       Deck ID: ${meta.deckId}`);
    }
  }

  // --- Work ---
  console.log(`\nProcessing ${units.length} work units...\n`);
  let successCount = 0;
  let errorCount = 0;

  for (const unit of units) {
    try {
      await Effect.runPromise(
        source.work(unit, { runId, source: "limitless-meta" }),
      );
      successCount++;
    } catch (err) {
      errorCount++;
      console.error(`  FAILED: ${unit.id} — ${err}`);
    }
  }

  console.log(`\n=== Results ===`);
  console.log(`  Success: ${successCount}`);
  console.log(`  Errors: ${errorCount}`);
  console.log(`  Run ID: ${runId}\n`);
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
