/**
 * Ingest server entrypoint.
 *
 * Modes:
 *   --dry-run   Uses no-op BatchLoader (logs instead of writing to BigQuery)
 *   default     Uses BatchLoader (requires GOOGLE_CLOUD_PROJECT env)
 *
 * Start locally:
 *   pnpm --filter @pokedojo/ingest start --dry-run
 *
 * Test with curl:
 *   curl http://localhost:8080/health
 *   curl -X POST http://localhost:8080/dispatch -H 'Content-Type: application/json' -d '{"source":"tcgdex","params":{"setLimit":1}}'
 */
import { getDb } from "@pokedojo/db";
import { BatchLoaderLive } from "@pokedojo/ingest-framework/src/batch-loader.js";
import { RunTrackerLive } from "@pokedojo/ingest-framework/src/run-tracker.js";
import { Effect, Layer, Logger, LogLevel } from "effect";

import { BigQueryClientLive } from "./bigquery/client.js";
import { BigQueryIngest, BigQueryIngestLive } from "./bigquery/ingest.js";
import { BrowserScraper, BrowserScraperLive } from "./browser-scrape.js";
import { BatchLoaderDryRun } from "./layers/batch-loader-dry-run.js";
import { makeAppLogger } from "./logger.js";
import { DispatchOrchestratorLive } from "./orchestration/dispatch-orchestrator.js";
import { WorkOrchestratorLive } from "./orchestration/work-orchestrator.js";
import { HttpLive } from "./server.js";
import { makeCloudDispatcher } from "./services/cloud-dispatcher.js";
import { Dispatcher, makeLocalDispatcher } from "./services/dispatcher.js";
import { makeLimitlessDecklistSource } from "./sources/limitless-decklist-source.js";
import { makeLimitlessMetaSource } from "./sources/limitless-meta-source.js";
import { makeLimitlessTournamentSource } from "./sources/limitless-tournament-source.js";
import { makePokeBeachArticleSource } from "./sources/pokebeach-article-source.js";
import { makePokemonNewsSource } from "./sources/pokemon-news-source.js";
import { makePokemonRulesSource } from "./sources/pokemon-rules-source.js";
import { makeRedditPostsSource } from "./sources/reddit-posts-source.js";
import { makeSourceRegistry } from "./sources/registry.js";
import { makeTcgdexCardSource } from "./sources/tcgdex-card-source.js";
import { makeTwitterSource } from "./sources/twitter-source.js";
import { makeYouTubeCommunitySource } from "./sources/youtube-community-source.js";
import { makeYouTubeVodSource } from "./sources/youtube-vod-source.js";
import { makeTracingLayer } from "./tracing.js";
import { makeYouTubeApiClient } from "./youtube/index.js";
import { makeTranscriptService } from "./youtube/index.js";

// --- Parse CLI flags ---

const isDryRun = process.argv.includes("--dry-run");
const serviceUrl = process.env.INGEST_SERVICE_URL;
const serviceAccountEmail = process.env.INGEST_SERVICE_ACCOUNT_EMAIL;
const youtubeApiKey = process.env.YOUTUBE_API_KEY ?? "";

// Per-upstream-website queue paths
const queuePaths: Record<string, string> = {};
for (const key of ["QUEUE_TCGDEX", "QUEUE_LIMITLESS", "QUEUE_YOUTUBE", "QUEUE_POKEBEACH", "QUEUE_REDDIT", "QUEUE_BROWSER"]) {
  const val = process.env[key];
  if (val) queuePaths[key] = val;
}

// --- Layers ---

const db = getDb();

const BatchLoaderLayer = isDryRun
  ? BatchLoaderDryRun
  : BatchLoaderLive({ db });

const DispatcherLive = Object.keys(queuePaths).length > 0 && serviceUrl && serviceAccountEmail
  ? Layer.succeed(Dispatcher, makeCloudDispatcher({ queuePaths, serviceAccountEmail, serviceUrl }))
  : Layer.succeed(Dispatcher, makeLocalDispatcher);

// Wrap Firestore client to match IngestFirestoreClient interface
const firestoreClient = { db };

const RunTrackerLayer = RunTrackerLive(firestoreClient);

// BigQuery stack: Client → Ingest
const BigQueryStack = BigQueryIngestLive.pipe(Layer.provide(BigQueryClientLive));

// Source registry needs BigQueryIngest to build TCGdex source
const SourceRegistryLayer = Layer.unwrapEffect(
  Effect.gen(function* () {
    const bqIngest = yield* BigQueryIngest;
    const browserScraper = yield* BrowserScraper;

    // YouTube shared services
    const youtube = makeYouTubeApiClient(youtubeApiKey);
    const transcript = makeTranscriptService();

    return makeSourceRegistry({
      "limitless-decklists": makeLimitlessDecklistSource({ bqIngest }),
      "limitless-meta": makeLimitlessMetaSource({ bqIngest }),
      "limitless-tournaments": makeLimitlessTournamentSource({ bqIngest }),
      "pokebeach-articles": makePokeBeachArticleSource({ bqIngest, browserScraper }),
      "pokemon-news": makePokemonNewsSource({ bqIngest, browserScraper }),
      "pokemon-rules": makePokemonRulesSource({ bqIngest, browserScraper }),
      "reddit-posts": makeRedditPostsSource({ bqIngest, browserScraper }),
      tcgdex: makeTcgdexCardSource({ bqIngest }),
      twitter: makeTwitterSource({ bqIngest, browserScraper }),
      "youtube-community": makeYouTubeCommunitySource({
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
      }),
      "youtube-vods": makeYouTubeVodSource({
        bqIngest,
        config: {
          playlistIds: [
            "PL1ZXmduPrAdk4aMFw0JTOtry_ahbq8ZUR", // Play! Pokémon TCG matches
          ],
          tournaments: [], // Loaded at runtime from BQ via params
        },
        transcript,
        youtube,
      }),
    });
  })
).pipe(Layer.provide(BigQueryStack), Layer.provide(BrowserScraperLive));

// Orchestrators depend on: RunTracker, SourceRegistry, Dispatcher
// BatchLoader requirement propagates up from Dispatcher.dispatch calls
const OrchestratorLayers = Layer.mergeAll(
  DispatchOrchestratorLive,
  WorkOrchestratorLive
).pipe(
  Layer.provide(RunTrackerLayer),
  Layer.provide(SourceRegistryLayer),
  Layer.provide(DispatcherLive)
);

// App layer provides everything, including BatchLoader for Dispatcher calls
const AppLayer = Layer.mergeAll(OrchestratorLayers, BatchLoaderLayer, RunTrackerLayer);

// --- Boot ---

const program = Layer.launch(
  Layer.provide(HttpLive, Layer.mergeAll(AppLayer, makeAppLogger(), makeTracingLayer()))
);

Effect.runFork(
  program.pipe(
    Logger.withMinimumLogLevel(LogLevel.Debug),
    Effect.tapErrorCause(Effect.logError)
  )
);

const mode = isDryRun ? "dry-run" : Object.keys(queuePaths).length > 0 ? "cloud" : "local";

process.stdout.write(
  `🚀 Ingest server starting on :${process.env.PORT ?? "8080"} (${mode} mode)\n`,
);
