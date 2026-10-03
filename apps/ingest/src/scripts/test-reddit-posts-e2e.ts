/* eslint-disable no-console, no-restricted-syntax */
/**
 * E2E test script for Reddit Posts source.
 * Exercises discover + work against the real Reddit JSON API and BigQuery.
 *
 * Usage:
 *   tsx src/scripts/test-reddit-posts-e2e.ts [--dry-run] [--verbose]
 *
 * Flags:
 *   --dry-run  Skip BQ write, just print what would be inserted
 *   --verbose  Show full metadata for each post
 *
 * Prerequisites:
 *   - GCP credentials (for BigQuery writes unless --dry-run)
 */
import { Effect } from "effect";

import type { BigQueryIngest } from "../bigquery/ingest.js";

import { BrowserScraper, BrowserScraperLive } from "../browser-scrape.js";
import { makeRedditPostsSource } from "../sources/reddit-posts-source.js";
import { disposeLiveBigQueryIngest, liveBigQueryIngest } from "./live-bq-ingest.js";

const dryRun = process.argv.includes("--dry-run");
const verbose = process.argv.includes("--verbose");

async function main() {
  console.log(`\n=== Reddit Posts E2E Test ${dryRun ? "(DRY RUN)" : ""} ===\n`);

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

  const browserScraper = await Effect.runPromise(
    Effect.provide(
      Effect.map(BrowserScraper, (s) => s),
      BrowserScraperLive,
    ),
  );
  const source = makeRedditPostsSource({ bqIngest, browserScraper });

  // 1. Discover
  console.log("--- DISCOVER ---");
  const discoverCtx = { lastRun: null, params: {} };
  const discoverResult = await Effect.runPromise(source.discover(discoverCtx));
  console.log(`Discovered ${discoverResult.length} posts\n`);

  if (discoverResult.length > 0) {
    console.log("Posts found:");
    for (const unit of discoverResult) {
      const meta = unit.metadata!;
      console.log(`  [${meta.category}] ${meta.title} (score: ${meta.score})`);
      if (verbose) {
        console.log(`    flair: ${meta.flair ?? "none"}`);
        console.log(`    comments: ${meta.numComments}, upvote_ratio: ${meta.upvoteRatio}`);
        console.log(`    url: ${meta.url}`);
        const selftext = String(meta.selftext ?? "").slice(0, 100);
        console.log(`    selftext: ${selftext}${selftext.length >= 100 ? "..." : ""}`);
      }
      console.log("");
    }
  }

  if (discoverResult.length === 0) {
    console.log("No posts discovered. Exiting.");
    return;
  }

  // 2. Work on first 3 posts
  const workSlice = discoverResult.slice(0, 3);
  console.log(`\n--- WORK (first ${workSlice.length} posts) ---`);
  const workCtx = { runId: "e2e-test-local", source: source.name };

  for (const unit of workSlice) {
    try {
      const workResult = await Effect.runPromise(source.work(unit, workCtx));
      console.log(`✓ ${unit.id}: ${JSON.stringify(workResult)}`);
    } catch (err) {
      console.error(`✗ ${unit.id}: FAILED`, err);
    }
  }

  console.log("\n--- DONE ---");
}

main().finally(disposeLiveBigQueryIngest).catch((err) => {
  console.error("Unhandled error:", err);
  process.exit(1);
});
