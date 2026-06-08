/* eslint-disable no-console, no-restricted-syntax */
/**
 * E2E test script for TCGPlayer Infinite Articles source.
 * Exercises discover + work against the real TCGPlayer site and BigQuery.
 *
 * Usage:
 *   npx tsx src/scripts/test-tcgplayer-e2e.ts [--dry-run]
 *
 * Flags:
 *   --dry-run  Skip BQ write, just print what would be inserted
 *
 * Prerequisites:
 *   - Browser context captured: pnpm context:capture tcgplayer
 *   - GCP credentials (for BigQuery writes unless --dry-run)
 */
import { BigQuery } from "@google-cloud/bigquery";
import { Effect, Layer } from "effect";

import { BigQueryClient } from "../bigquery/client.js";
import { BigQueryIngest, BigQueryIngestLive } from "../bigquery/ingest.js";
import { BrowserScraper, BrowserScraperLive } from "../browser-scrape.js";
import { makeTcgplayerArticleSource } from "../sources/tcgplayer-article-source.js";

const dryRun = process.argv.includes("--dry-run");

async function main() {
  console.log(`\n=== TCGPlayer Articles E2E Test ${dryRun ? "(DRY RUN)" : ""} ===\n`);

  // Build BrowserScraper from live layer
  const browserScraper = await Effect.runPromise(
    Effect.provide(
      Effect.map(BrowserScraper, (s) => s),
      BrowserScraperLive,
    ),
  );

  // Build bqIngest — in dry-run mode, mock it
  let bqIngest: BigQueryIngest;
  if (dryRun) {
    bqIngest = {
      loadItems: (rows) => {
        console.log(`[DRY RUN] Would insert ${rows.length} rows to BigQuery`);
        for (const row of rows.slice(0, 3)) {
          console.log(`  - ${row.source_item_id}: "${row.title}" (${row.category})`);
        }
        return Effect.succeed({ insertedCount: rows.length, skippedCount: 0 });
      },
      mergeItems: (rows) => {
        console.log(`[DRY RUN] Would merge ${rows.length} rows to BigQuery`);
        for (const row of rows.slice(0, 3)) {
          console.log(`  - ${row.source_item_id}: "${row.title}" (${row.category})`);
        }
        return Effect.succeed({ insertedCount: rows.length, mergedCount: 0, updatedCount: 0 });
      },
    };
  } else {
    const clientLayer = Layer.succeed(BigQueryClient, {
      dataset: "pokedojo_ingest",
      instance: new BigQuery({ projectId: "pokemon-496719" }),
      table: "raw_items",
    });
    const ingestLayer = Layer.provide(BigQueryIngestLive, clientLayer);
    bqIngest = await Effect.runPromise(
      Effect.provide(Effect.map(BigQueryIngest, (s) => s), ingestLayer),
    );
  }

  const source = makeTcgplayerArticleSource({ bqIngest, browserScraper });

  // 1. Discover
  console.log("--- DISCOVER ---");
  const discoverCtx = { lastRun: null, params: {} };
  const discoverResult = await Effect.runPromise(source.discover(discoverCtx));
  console.log(`Discovered ${discoverResult.length} articles\n`);

  if (discoverResult.length > 0) {
    console.log("Articles found:");
    for (const unit of discoverResult) {
      const meta = unit.metadata!;
      console.log(`  [${meta.category}] ${meta.title}`);
      console.log(`    → ${meta.url}\n`);
    }
  }

  if (discoverResult.length === 0) {
    console.log("No articles discovered. Exiting.");
    return;
  }

  // 2. Work on first article
  console.log("\n--- WORK (first article) ---");
  const firstUnit = discoverResult[0];
  const workCtx = { runId: "e2e-test-local", source: source.name };

  try {
    const workResult = await Effect.runPromise(source.work(firstUnit, workCtx));
    console.log("Work result:", JSON.stringify(workResult, null, 2));
  } catch (err) {
    console.error("Work FAILED:", err);
    if (err instanceof Error && err.message.includes("ContextNotFound")) {
      console.log("\n⚠️  Browser context not found. Run:");
      console.log("   pnpm --filter @pokedojo/ingest context:capture tcgplayer\n");
    }
  }

  console.log("\n--- DONE ---");
}

main().catch((err) => {
  console.error("Unhandled error:", err);
  process.exit(1);
});
