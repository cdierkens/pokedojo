/**
 * Ingest server entrypoint.
 */
import { getDb } from "@pokedojo/db";
import { BatchLoaderLive } from "@pokedojo/ingest-framework/src/batch-loader.js";
import { RunCompletionLive } from "@pokedojo/ingest-framework/src/run-completion.js";
import { RunStoreLive } from "@pokedojo/ingest-framework/src/run-store.js";
import { SourceMutexLive } from "@pokedojo/ingest-framework/src/source-mutex.js";
import { StaleUnitSweeperLive } from "@pokedojo/ingest-framework/src/stale-unit-sweeper.js";
import { UnitTrackerLive } from "@pokedojo/ingest-framework/src/unit-tracker.js";
import { Effect, Layer, Logger, LogLevel } from "effect";

import { BigQueryClient, BigQueryClientLive } from "./bigquery/client.js";
import { BigQueryIngest, BigQueryIngestLive, withDisplayName } from "./bigquery/ingest.js";
import { BrowserScraper, BrowserScraperLive } from "./browser-scrape.js";
import { BatchLoaderDryRun } from "./layers/batch-loader-dry-run.js";
import { makeAppLogger } from "./logger.js";
import { DispatchOrchestratorLive } from "./orchestration/dispatch-orchestrator.js";
import { WorkOrchestratorLive } from "./orchestration/work-orchestrator.js";
import { HttpLive } from "./server.js";
import { makeCloudDispatcher } from "./services/cloud-dispatcher.js";
import { Dispatcher, makeLocalDispatcher } from "./services/dispatcher.js";
import {
  loadExistingLimitlessDeckIds,
  makeLimitlessDecklistSource,
} from "./sources/limitless-decklist-source.js";
import { makeLimitlessMatchupSource } from "./sources/limitless-matchup-source.js";
import { makeLimitlessMetaSource } from "./sources/limitless-meta-source.js";
import { makeLimitlessPlayDecklistSource } from "./sources/limitless-play-decklist-source.js";
import { makeLimitlessTournamentSource } from "./sources/limitless-tournament-source.js";
import { makePokeBeachArticleSource } from "./sources/pokebeach-article-source.js";
import { makePokeGymArticleSource } from "./sources/pokegym-article-source.js";
import { makePokemonNewsSource } from "./sources/pokemon-news-source.js";
import { makePokemonRulesSource } from "./sources/pokemon-rules-source.js";
import { makePokemonCardArticleSource } from "./sources/pokemoncard-article-source.js";
import { makeRedditPostsSource } from "./sources/reddit-posts-source.js";
import { makeSourceRegistry } from "./sources/registry.js";
import { loadExistingRssItemIds, makeRssFeedsSource } from "./sources/rss-feeds-source.js";
import { makeTcgdexCardSource } from "./sources/tcgdex-card-source.js";
import { makeTcgplayerArticleSource } from "./sources/tcgplayer-article-source.js";
import { makeTwitterSource } from "./sources/twitter-source.js";
import { makeYouTubeCommunitySource } from "./sources/youtube-community-source.js";
import { makeYouTubeCreatorsSource } from "./sources/youtube-creators-source.js";
import {
  loadExistingYouTubeVodIds,
  makeYouTubeVodSource,
  YOUTUBE_VOD_PLAYLIST_IDS,
} from "./sources/youtube-vod-source.js";
import { makeTracingLayer } from "./tracing.js";
import { makeTranscriptService, makeYouTubeApiClient } from "./youtube/index.js";

const isDryRun = process.argv.includes("--dry-run");
const serviceUrl = process.env.INGEST_SERVICE_URL;
const serviceAccountEmail = process.env.INGEST_SERVICE_ACCOUNT_EMAIL;
const youtubeApiKey = process.env.YOUTUBE_API_KEY ?? "";

const queuePaths: Record<string, string> = {};
for (const key of ["QUEUE_TCGDEX", "QUEUE_LIMITLESS", "QUEUE_YOUTUBE", "QUEUE_POKEBEACH", "QUEUE_POKEGYM", "QUEUE_REDDIT", "QUEUE_BROWSER", "QUEUE_RSS"]) {
  const val = process.env[key];
  if (val) queuePaths[key] = val;
}

const db = getDb();

const BatchLoaderLayer = isDryRun
  ? BatchLoaderDryRun
  : BatchLoaderLive({ db });

const DispatcherLive = Object.keys(queuePaths).length > 0 && serviceUrl && serviceAccountEmail
  ? Layer.succeed(Dispatcher, makeCloudDispatcher({ queuePaths, serviceAccountEmail, serviceUrl }))
  : Layer.succeed(Dispatcher, makeLocalDispatcher);

const firestoreClient = { db };

const BaseRunServices = Layer.mergeAll(
  RunCompletionLive(firestoreClient),
  RunStoreLive(firestoreClient),
  SourceMutexLive(firestoreClient),
  UnitTrackerLive(firestoreClient),
);

const SweeperLayer = StaleUnitSweeperLive(firestoreClient).pipe(
  Layer.provide(BaseRunServices),
);

const RunServiceLayer = Layer.mergeAll(BaseRunServices, SweeperLayer);

const BigQueryStack = Layer.mergeAll(
  BigQueryClientLive,
  BigQueryIngestLive.pipe(Layer.provide(BigQueryClientLive)),
);

const SourceRegistryLayer = Layer.unwrapEffect(
  Effect.gen(function* () {
    const bqClient = yield* BigQueryClient;
    const bqIngest = yield* BigQueryIngest;
    const browserScraper = yield* BrowserScraper;

    const youtube = makeYouTubeApiClient(youtubeApiKey);
    const transcript = makeTranscriptService();

    return makeSourceRegistry({
      "limitless-decklists": makeLimitlessDecklistSource({
        bqIngest: withDisplayName(bqIngest, "Limitless TCG"),
        existingDeckIds: () => loadExistingLimitlessDeckIds(bqClient),
      }),
      "limitless-matchups": makeLimitlessMatchupSource({ bqIngest: withDisplayName(bqIngest, "Limitless TCG") }),
      "limitless-meta": makeLimitlessMetaSource({ bqIngest: withDisplayName(bqIngest, "Limitless TCG") }),
      "limitless-play-decklists": makeLimitlessPlayDecklistSource({ bqIngest: withDisplayName(bqIngest, "Limitless Play") }),
      "limitless-tournaments": makeLimitlessTournamentSource({ bqIngest: withDisplayName(bqIngest, "Limitless TCG") }),
      "pokebeach-articles": makePokeBeachArticleSource({ bqIngest: withDisplayName(bqIngest, "PokéBeach"), browserScraper }),
      "pokegym-articles": makePokeGymArticleSource({ bqIngest: withDisplayName(bqIngest, "PokéGym") }),
      "pokemon-news": makePokemonNewsSource({ bqIngest: withDisplayName(bqIngest, "Pokémon.com"), browserScraper }),
      "pokemon-rules": makePokemonRulesSource({ bqIngest: withDisplayName(bqIngest, "Pokémon Rules"), browserScraper }),
      "pokemoncard-articles": makePokemonCardArticleSource({ bqIngest: withDisplayName(bqIngest, "PokémonCard.io"), browserScraper }),
      "reddit-posts": makeRedditPostsSource({ bqIngest: withDisplayName(bqIngest, "r/pkmntcg"), browserScraper }),
      "rss-feeds": makeRssFeedsSource({
        bqIngest: withDisplayName(bqIngest, "RSS"),
        config: {
          feeds: [
            {
              category: "strategy",
              contentType: "article",
              feedKey: "celios-network",
              feedName: "Celio's Network",
              url: "https://celiosnetwork.substack.com/feed",
            },
            {
              category: "meta-analysis",
              contentType: "podcast",
              feedKey: "uncommon-energy",
              feedName: "Uncommon Energy",
              url: "https://anchor.fm/s/8755b1a8/podcast/rss",
            },
            {
              category: "meta-analysis",
              contentType: "podcast",
              feedKey: "metapod",
              feedName: "Meta Pod",
              url: "https://anchor.fm/s/238c39d0/podcast/rss",
            },
          ],
        },
        existingItemIds: () => loadExistingRssItemIds(bqClient),
      }),
      tcgdex: makeTcgdexCardSource({ bqIngest: withDisplayName(bqIngest, "TCGdex") }),
      "tcgplayer-articles": makeTcgplayerArticleSource({ bqIngest: withDisplayName(bqIngest, "TCGPlayer"), browserScraper }),
      twitter: makeTwitterSource({ bqIngest: withDisplayName(bqIngest, "Twitter"), browserScraper }),
      "youtube-community": makeYouTubeCommunitySource({
        bqIngest: withDisplayName(bqIngest, "YouTube"),
        config: {
          queries: [
            "pokemon tcg competitive",
            "pokemon tcg deck profile",
            "pokemon tcg tournament",
            "pokemon tcg rogue deck",
            "pokemon tcg expanded",
            "pokemon tcg tabletop",
          ],
        },
        transcript,
        youtube,
      }),
      "youtube-creators": makeYouTubeCreatorsSource({
        bqIngest: withDisplayName(bqIngest, "YouTube"),
        config: {
          channels: [
            { handle: "@AzulGG", title: "AzulGG" },
            { handle: "@OmniPoke", title: "OmniPoke" },
            { handle: "@TrickyGym", title: "Tricky Gym" },
            { handle: "@ZapdosTCG", title: "ZapdosTCG" },
            { handle: "@CeliosNetwork", title: "Celio's Network" },
            { handle: "@RahulReddy", title: "Rahul Reddy" },
            { handle: "@ForTheWinTCG", title: "ForTheWinTCG" },
            { handle: "@TimDanklin", title: "Tim Danklin" },
            { handle: "@TrustYourPilotTCG", title: "TrustYourPilot" },
            { handle: "@BruceBuildsDecks", title: "Bruce Builds Decks" },
            { handle: "@WhimsicottTCG", title: "Whimsicast" },
          ],
        },
        transcript,
        youtube,
      }),
      "youtube-vods": makeYouTubeVodSource({
        bqIngest: withDisplayName(bqIngest, "YouTube"),
        config: {
          playlistIds: YOUTUBE_VOD_PLAYLIST_IDS,
          tournaments: [],
        },
        existingVideoIds: () => loadExistingYouTubeVodIds(bqClient),
        transcript,
        youtube,
      }),
    });
  })
).pipe(Layer.provide(BigQueryStack), Layer.provide(BrowserScraperLive));

const OrchestratorLayers = Layer.mergeAll(
  DispatchOrchestratorLive,
  WorkOrchestratorLive
).pipe(
  Layer.provide(RunServiceLayer),
  Layer.provide(SourceRegistryLayer),
  Layer.provide(DispatcherLive)
);

const AppLayer = Layer.mergeAll(OrchestratorLayers, BatchLoaderLayer, RunServiceLayer);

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
  `🚀 Ingest server starting on :${process.env.PORT ?? "8080"} (${mode} mode)
`,
);
