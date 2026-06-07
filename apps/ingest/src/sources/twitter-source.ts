/**
 * Twitter source — discovers tweets from the X.com home feed using BrowserScraper.
 *
 * Destination: BQ (source='twitter', category='community', content_type='tweet')
 * Scheduler:   pokedojo-twitter-daily (PAUSED — requires local Chrome)
 * Discovery:   BrowserScraper loads x.com/home with saved context → cheerio parse tweets
 * Work:        Write discovered tweet metadata to BigQuery as content_type "tweet"
 */
import type {
  DiscoverContext,
  Source,
  WatermarkContext,
  WorkContext,
} from "@pokedojo/ingest-framework/src/source.js";

import { DiscoverError, WorkError } from "@pokedojo/ingest-framework";
import { Effect } from "effect";

import type { BigQueryIngest } from "../bigquery/ingest.js";
import type { RawItemRow } from "../bigquery/schema.js";
import type { BrowserScraper } from "../browser-scrape.js";

import { stableContentHash } from "../bigquery/schema.js";
import { parseTweets } from "../twitter/scraper.js";

// --- Constants ---

const HOME_FEED_URL = "https://x.com/home";

// --- Watermark shape ---

interface TwitterWatermark {
  readonly processedIds: readonly string[];
  readonly syncedAt: string;
}

// --- Module-level state for discovery metadata ---

let lastDiscoveredIds: string[] = [];

// --- Factory ---

/**
 * Create a Twitter source with injected BigQuery writer and BrowserScraper.
 */
export const makeTwitterSource = (deps: {
  bqIngest: BigQueryIngest;
  browserScraper: BrowserScraper;
}): Source => ({
  computeWatermark: (ctx: WatermarkContext) => {
    const prevWatermark = ctx.run.watermark as TwitterWatermark | undefined; // eslint-disable-line @typescript-eslint/consistent-type-assertions -- opaque watermark from previous run
    const discoveredIds = Array.isArray(ctx.run.metadata?.discoveredIds)
      ? (ctx.run.metadata.discoveredIds as string[]) // eslint-disable-line @typescript-eslint/consistent-type-assertions -- array from getDiscoveryMetadata
      : [];

    // Keep only last 500 IDs to prevent unbounded growth
    const combined = [...(prevWatermark?.processedIds ?? []), ...discoveredIds];
    const processedIds = combined.slice(-500);

    return Effect.succeed({
      processedIds,
      syncedAt: new Date().toISOString(),
    });
  },

  discover: (ctx: DiscoverContext<unknown>) =>
    deps.browserScraper
      .scrapeWithContext("twitter", HOME_FEED_URL)
      .pipe(
        Effect.map((result) => {
          const tweets = parseTweets(result.html);

          // Dedup against watermark
          const watermark = ctx.lastRun?.watermark as TwitterWatermark | undefined; // eslint-disable-line @typescript-eslint/consistent-type-assertions -- opaque watermark
          const processedIds = new Set(watermark?.processedIds ?? []);

          const units = tweets
            .filter((t) => !processedIds.has(t.statusId))
            .map((t) => ({
              id: t.statusId,
              metadata: {
                authorHandle: t.authorHandle,
                authorName: t.authorName,
                fullText: t.fullText,
                hashtags: t.hashtags,
                isQuote: t.isQuote,
                isRetweet: t.isRetweet,
                likes: t.likes,
                mediaUrls: t.mediaUrls,
                publishedAt: t.publishedAt,
                replies: t.replies,
                retweets: t.retweets,
                sourceUrl: t.sourceUrl,
              },
            }));

          lastDiscoveredIds = units.map((u) => u.id);
          return units;
        }),
        Effect.mapError(
          (cause) =>
            new DiscoverError({
              cause,
              message: `Failed to discover tweets: ${String(cause)}`,
              source: "twitter",
            }),
        ),
      ),

  getDiscoveryMetadata: () => ({ discoveredIds: [...lastDiscoveredIds] }),

  name: "twitter",

  work: (unit, ctx: WorkContext) =>
    Effect.gen(function* () {
      const meta =
        unit.metadata != null && typeof unit.metadata === "object"
          ? (unit.metadata as Record<string, unknown>) // eslint-disable-line @typescript-eslint/consistent-type-assertions -- narrowed via typeof
          : {};

      const authorHandle = typeof meta.authorHandle === "string" ? meta.authorHandle : "unknown";
      const authorName = typeof meta.authorName === "string" ? meta.authorName : "";
      const fullText = typeof meta.fullText === "string" ? meta.fullText : "";
      const publishedAt = typeof meta.publishedAt === "string" ? meta.publishedAt : new Date().toISOString();
      const likes = typeof meta.likes === "number" ? meta.likes : 0;
      const retweets = typeof meta.retweets === "number" ? meta.retweets : 0;
      const replies = typeof meta.replies === "number" ? meta.replies : 0;
      const isRetweet = typeof meta.isRetweet === "boolean" ? meta.isRetweet : false;
      const isQuote = typeof meta.isQuote === "boolean" ? meta.isQuote : false;
      const sourceUrl = typeof meta.sourceUrl === "string" ? meta.sourceUrl : `https://x.com/i/status/${unit.id}`;
      const mediaUrls = Array.isArray(meta.mediaUrls) ? meta.mediaUrls : [];
      const hashtags = Array.isArray(meta.hashtags) ? meta.hashtags : [];

      // Title: @handle: first 100 chars of text
      const title = `@${authorHandle}: ${fullText.slice(0, 100)}${fullText.length > 100 ? "…" : ""}`;

      const rowMetadata = {
        author_handle: authorHandle,
        author_name: authorName,
        full_text: fullText,
        is_quote: isQuote,
        is_retweet: isRetweet,
        likes,
        media_urls: mediaUrls,
        replies,
        retweets,
        source_url: sourceUrl,
      };

      const hash = stableContentHash(rowMetadata);

      const row: RawItemRow = {
        category: "community",
        content_hash: hash,
        content_type: "tweet",
        ingested_at: new Date().toISOString(),
        metadata: rowMetadata,
        published_at: new Date(publishedAt).toISOString(),
        row_id: `twitter:tweet:${unit.id}:${ctx.runId}`,
        run_id: ctx.runId,
        source: "twitter",
        source_item_id: unit.id,
        tags: hashtags.filter((t): t is string => typeof t === "string"),
        title,
      };

      const result = yield* deps.bqIngest
        .mergeItems([row], ["source_item_id", "source", "content_type"])
        .pipe(
          Effect.mapError((e) => new WorkError(`BigQuery write failed: ${e.message}`, e)),
        );

      return { rowsWritten: result.insertedCount };
    }),
});
