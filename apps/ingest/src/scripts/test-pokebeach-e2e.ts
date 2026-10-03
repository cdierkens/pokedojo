/* eslint-disable no-console, no-restricted-syntax */
/**
 * E2E test script for PokeBeach Articles source.
 * Exercises discover + work against the real PokeBeach site and BigQuery.
 *
 * Usage:
 *   tsx src/scripts/test-pokebeach-e2e.ts [--dry-run]
 *
 * Flags:
 *   --dry-run  Skip BQ write, just print what would be inserted
 *
 * Prerequisites:
 *   - Google Chrome installed (or on macOS, in /Applications)
 *   - Browser context captured: pnpm context:capture pokebeach
 *   - GCP credentials (for BigQuery writes unless --dry-run)
 */
import { Effect } from "effect";

import type { BigQueryIngest } from "../bigquery/ingest.js";

import { BrowserScraper, BrowserScraperLive } from "../browser-scrape.js";
import { makePokeBeachArticleSource } from "../sources/pokebeach-article-source.js";
import { disposeLiveBigQueryIngest, liveBigQueryIngest } from "./live-bq-ingest.js";

const dryRun = process.argv.includes("--dry-run");

async function main() {
  console.log(`\n=== PokeBeach Articles E2E Test ${dryRun ? "(DRY RUN)" : ""} ===\n`);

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
      appendItems: (rows) => {
        console.log(`[DRY RUN] Would append ${rows.length} rows to BigQuery`);
        return Effect.succeed({ appendedCount: 0, collapsedCount: 0 });
      },
    };
  } else {
    bqIngest = await liveBigQueryIngest();
  }

  const source = makePokeBeachArticleSource({ bqIngest, browserScraper });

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
      console.log("   pnpm --filter @pokedojo/ingest context:capture pokebeach\n");
    }
  }

  console.log("\n--- DONE ---");
}

main().finally(disposeLiveBigQueryIngest).catch((err) => {
  console.error("Unhandled error:", err);
  process.exit(1);
});
