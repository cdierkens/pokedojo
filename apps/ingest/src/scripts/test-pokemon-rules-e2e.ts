/* eslint-disable no-console, no-restricted-syntax */
/**
 * E2E test script for Pokemon Rules source.
 * Exercises discover against the real pokemon.com rules page.
 *
 * Usage:
 *   tsx src/scripts/test-pokemon-rules-e2e.ts [--dry-run]
 *
 * Flags:
 *   --dry-run  Skip BQ write, just print discovered documents
 *
 * Prerequisites:
 *   - Google Chrome installed (or on macOS, in /Applications)
 *   - Browser context captured: pnpm context:capture pokemon
 *   - GCP credentials (for BigQuery writes unless --dry-run)
 */
import { BigQuery } from "@google-cloud/bigquery";
import { Effect, Layer } from "effect";

import { BigQueryClient } from "../bigquery/client.js";
import { BigQueryIngest, BigQueryIngestLive } from "../bigquery/ingest.js";
import { BrowserScraper, BrowserScraperLive } from "../browser-scrape.js";
import { GeminiService, GeminiServiceLive } from "../summarize/gemini.js";
import { makePokemonRulesSource } from "../sources/pokemon-rules-source.js";

import type { GeminiServiceApi } from "../summarize/gemini.js";

const dryRun = process.argv.includes("--dry-run");
const useGemini = process.argv.includes("--with-gemini") || !dryRun;

async function resolveGemini(): Promise<GeminiServiceApi> {
  return Effect.runPromise(
    Effect.provide(
      Effect.map(GeminiService, (s) => s),
      GeminiServiceLive,
    ),
  );
}

async function main() {
  console.log(`\n=== Pokemon Rules E2E Test ${dryRun ? "(DRY RUN)" : ""} ===\n`);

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
      loadItems: () => Effect.succeed({ insertedCount: 0, skippedCount: 0, updatedCount: 0 }),
      mergeItems: () => Effect.succeed({ insertedCount: 0, mergedCount: 0, updatedCount: 0 }),
    };
  } else {
    const bqClient = new BigQuery();
    const BigQueryClientLive = Layer.succeed(BigQueryClient, {
      dataset: "pokedojo",
      instance: bqClient,
      table: "raw_items",
    });
    bqIngest = await Effect.runPromise(
      Effect.provide(
        Effect.map(BigQueryIngest, (s) => s),
        BigQueryIngestLive.pipe(Layer.provide(BigQueryClientLive)),
      ),
    );
  }

  // Build Gemini service (for PDF structuring)
  let geminiService: Awaited<ReturnType<typeof resolveGemini>> | undefined;
  if (useGemini) {
    console.log("🤖 Initializing Gemini service for PDF structuring...");
    try {
      geminiService = await resolveGemini();
      console.log("   ✅ Gemini ready\n");
    } catch (err) {
      console.log(`   ⚠️  Gemini unavailable, falling back to regex: ${err}\n`);
    }
  }

  const source = makePokemonRulesSource({ bqIngest, browserScraper, llm: geminiService });

  // --- Discover ---
  console.log("🔍 Running discover...\n");
  try {
    const units = await Effect.runPromise(
      source.discover({ lastRun: null, params: undefined }),
    );
    console.log(`📋 Discovered ${units.length} TCG rules documents:\n`);
    for (const unit of units) {
      const meta = unit.metadata!;
      const isPdf = meta.isPdf ? "📄 PDF" : "🌐 HTML";
      console.log(`  ${isPdf} [${meta.category}] ${meta.title}`);
      console.log(`      slug: ${unit.id}`);
      console.log(`      url:  ${meta.url}\n`);
    }

    if (units.length === 0) {
      console.log("⚠️  No documents discovered — check if page structure changed");
      process.exit(1);
    }

    // --- Work (first document only, as a sample) ---
    if (!dryRun && units.length > 0) {
      const sample = units[0];
      console.log(`\n📥 Processing sample document: ${sample.id}...`);
      const result = await Effect.runPromise(
        source.work(sample, { runId: `test-${Date.now()}`, source: "pokemon-rules" }),
      );
      console.log(`   Result:`, result);
    }

    // --- Work all in dry-run (normalizer only, skip BQ) ---
    if (dryRun && units.length > 0) {
      console.log(`\n📥 Processing all ${units.length} documents (dry-run, BQ mocked)...\n`);
      for (const unit of units) {
        const meta = unit.metadata!;
        console.log(`  ⏳ ${meta.title}...`);
        try {
          const result = await Effect.runPromise(
            source.work(unit, { runId: `dryrun-${Date.now()}`, source: "pokemon-rules" }),
          );
          console.log(`     ✅ ${JSON.stringify(result)}`);
        } catch (err) {
          console.log(`     ❌ Failed: ${err}`);
        }
      }
    }
  } catch (err) {
    console.error("❌ Error:", err);
    process.exit(1);
  }

  console.log("\n✅ Done\n");
}

main();
