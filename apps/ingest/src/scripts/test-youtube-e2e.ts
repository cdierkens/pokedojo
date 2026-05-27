/* eslint-disable no-console, no-restricted-syntax */
/**
 * E2E test script for YouTube sources.
 * Exercises discover + work against real YouTube API and BigQuery.
 *
 * Usage:
 *   YOUTUBE_API_KEY=... tsx src/scripts/test-youtube-e2e.ts [community|vod]
 */
import { BigQuery } from "@google-cloud/bigquery";
import { Effect, Layer } from "effect";

import { BigQueryClient } from "../bigquery/client.js";
import { BigQueryIngest, BigQueryIngestLive } from "../bigquery/ingest.js";
import { makeYouTubeCommunitySource } from "../sources/youtube-community-source.js";
import { makeYouTubeVodSource } from "../sources/youtube-vod-source.js";
import { makeTranscriptService, makeYouTubeApiClient } from "../youtube/index.js";

const apiKey = process.env.YOUTUBE_API_KEY;
if (!apiKey) {
  console.error("Missing YOUTUBE_API_KEY env var");
  process.exit(1);
}

const sourceArg = process.argv[2] ?? "community";
const key: string = apiKey;

async function main() {
  const youtube = makeYouTubeApiClient(key);
  const transcript = makeTranscriptService();

  // Build bqIngest from Effect layers
  const clientLayer = Layer.succeed(BigQueryClient, {
    dataset: "pokedojo_ingest",
    instance: new BigQuery({ projectId: "pokemon-496719" }),
    table: "raw_items",
  });
  const ingestLayer = Layer.provide(BigQueryIngestLive, clientLayer);
  const bqIngest = await Effect.runPromise(
    Effect.provide(Effect.map(BigQueryIngest, (s) => s), ingestLayer)
  );

  const source =
    sourceArg === "vod"
      ? makeYouTubeVodSource({
          bqIngest,
          config: {
            // Play! Pokémon uploads playlist (UC → UU prefix)
            playlistIds: ["UUimuIKQp7_Wlk9lcoSgtaFA"],
            tournaments: [],
          },
          transcript,
          youtube,
        })
      : makeYouTubeCommunitySource({
          bqIngest,
          config: {
            queries: [
              "pokemon tcg competitive",
              "pokemon tcg deck profile",
              "pokemon tcg tournament",
            ],
          },
          transcript,
          youtube,
        });

  console.log(`\n=== Testing source: ${source.name} ===\n`);

  // 1. Discover
  console.log("--- DISCOVER ---");
  const discoverCtx = { lastRun: null, params: {} };
  const discoverResult = await Effect.runPromise(
    source.discover(discoverCtx)
  );
  console.log(`Discovered ${discoverResult.length} work units`);
  if (discoverResult.length > 0) {
    console.log("First 3 units:");
    for (const unit of discoverResult.slice(0, 3)) {
      console.log(`  - ${unit.id} ${JSON.stringify(unit.metadata ?? {})}`);
    }
  }

  if (discoverResult.length === 0) {
    console.log("No units discovered. Exiting.");
    return;
  }

  // 2. Work on first unit
  console.log("\n--- WORK (first unit) ---");
  const firstUnit = discoverResult[0];
  const workCtx = { runId: "e2e-test", source: source.name };

  try {
    const workResult = await Effect.runPromise(
      source.work(firstUnit, workCtx)
    );
    console.log("Work result:", JSON.stringify(workResult, null, 2));
  } catch (err) {
    console.error("Work FAILED:", err);
  }

  console.log("\n--- DONE ---");
}

main().catch((err) => {
  console.error("Unhandled error:", err);
  process.exit(1);
});
