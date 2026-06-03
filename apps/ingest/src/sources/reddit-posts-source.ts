/**
 * Reddit Posts source — discovers top posts from r/pkmntcg and writes to BigQuery.
 *
 * Destination: BQ (source='reddit', category=inferred, content_type='post')
 * Scheduler:   pokedojo-reddit-posts-daily (PAUSED — uses BrowserScraper for content)
 * Discovery:   Fetches top/week from old.reddit.com JSON API (no auth, no browser).
 * Work:        BrowserScraper fetches full post content, writes to BQ.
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
import { isOnTopic } from "../content-filter.js";
import { fetchRedditPosts, getPostContent } from "../reddit/scraper.js";

// --- Watermark shape ---

interface RedditPostsWatermark {
  readonly processedIds: readonly string[];
  readonly syncedAt: string;
}

// --- Module-level state for discovery metadata ---

let lastDiscoveredIds: string[] = [];

// --- Factory ---

/**
 * Create a Reddit Posts source with injected BigQuery writer.
 */
export const makeRedditPostsSource = (deps: {
  bqIngest: BigQueryIngest;
  browserScraper: BrowserScraper;
}): Source => ({
  computeWatermark: (ctx: WatermarkContext) => {
    const prevWatermark = ctx.run.watermark as RedditPostsWatermark | undefined; // eslint-disable-line @typescript-eslint/consistent-type-assertions -- opaque watermark from previous run
    const discoveredIds = Array.isArray(ctx.run.metadata?.discoveredIds)
      ? (ctx.run.metadata.discoveredIds as string[]) // eslint-disable-line @typescript-eslint/consistent-type-assertions -- array from getDiscoveryMetadata
      : [];

    return Effect.succeed({
      processedIds: [
        ...(prevWatermark?.processedIds ?? []),
        ...discoveredIds,
      ],
      syncedAt: new Date().toISOString(),
    });
  },

  discover: (ctx: DiscoverContext<unknown>) =>
    fetchRedditPosts({ browserScraper: deps.browserScraper, maxResults: 25 }).pipe(
      Effect.map((posts) => {
        // Dedup against watermark
        const watermark = ctx.lastRun?.watermark as RedditPostsWatermark | undefined; // eslint-disable-line @typescript-eslint/consistent-type-assertions -- opaque watermark
        const processedIds = new Set(watermark?.processedIds ?? []);

        const units = posts
          .filter((p) => !processedIds.has(p.id))
          .map((p) => ({
            id: p.id,
            metadata: {
              category: p.category,
              flair: p.flair,
              numComments: p.numComments,
              publishedAt: p.publishedAt,
              score: p.score,
              selftext: p.selftext,
              title: p.title,
              upvoteRatio: p.upvoteRatio,
              url: p.url,
            },
          }));

        lastDiscoveredIds = units.map((u) => u.id);
        return units;
      }),
      Effect.mapError(
        (cause) =>
          new DiscoverError({
            cause,
            message: `Failed to discover Reddit posts: ${cause.message}`,
            source: "reddit-posts",
          }),
      ),
    ),

  getDiscoveryMetadata: () => ({ discoveredIds: [...lastDiscoveredIds] }),

  name: "reddit-posts",

  work: (unit, ctx: WorkContext) =>
    Effect.gen(function* () {
      const meta =
        unit.metadata != null && typeof unit.metadata === "object"
          ? (unit.metadata as Record<string, unknown>) // eslint-disable-line @typescript-eslint/consistent-type-assertions -- narrowed via typeof
          : {};

      const title = typeof meta.title === "string" ? meta.title : unit.id;

      // Topic filter — skip off-topic content
      const topicCheck = isOnTopic(title);
      if (!topicCheck.pass) {
        yield* Effect.logInfo(`Blocked off-topic item: "${title}" (reason: ${topicCheck.reason})`);
        return { rowsWritten: 0, skipped: "off-topic" };
      }

      const url = typeof meta.url === "string" ? meta.url : `https://reddit.com/r/pkmntcg/comments/${unit.id}`;
      const selftext = typeof meta.selftext === "string" ? meta.selftext : "";
      const score = typeof meta.score === "number" ? meta.score : 0;
      const numComments = typeof meta.numComments === "number" ? meta.numComments : 0;
      const upvoteRatio = typeof meta.upvoteRatio === "number" ? meta.upvoteRatio : 0;
      const flair = typeof meta.flair === "string" ? meta.flair : null;
      const category = typeof meta.category === "string" ? meta.category : "community";
      const publishedAt = typeof meta.publishedAt === "string" ? meta.publishedAt : new Date().toISOString().slice(0, 10);

      // Get body content (selftext or title fallback)
      const bodyContent = getPostContent({
        createdUtc: 0,
        flair,
        id: unit.id,
        numComments,
        permalink: "",
        score,
        selftext,
        stickied: false,
        title,
        upvoteRatio,
      });

      const rowMetadata = {
        flair,
        num_comments: numComments,
        score,
        selftext: bodyContent,
        source_url: url,
        upvote_ratio: upvoteRatio,
      };

      const hash = stableContentHash(rowMetadata);

      const row: RawItemRow = {
        category: normalizeCategory(category),
        content_hash: hash,
        content_type: "post",
        ingested_at: new Date().toISOString(),
        metadata: rowMetadata,
        published_at: new Date(publishedAt).toISOString(),
        row_id: `reddit:post:${unit.id}:${ctx.runId}`,
        run_id: ctx.runId,
        source: "reddit",
        source_item_id: unit.id,
        tags: flair ? [flair] : [],
        title,
      };

      const result = yield* deps.bqIngest
        .mergeItems([row], ["source_item_id", "source", "content_type"])
        .pipe(
          Effect.mapError((e) => new WorkError(`BigQuery write failed: ${e.message}`, e)),
        );

      return { rowsWritten: result.insertedCount + result.updatedCount };
    }),
});

// --- Helpers ---

/** Narrow a string category to one of the valid BQ CategoryLiteral values */
function normalizeCategory(cat: string): RawItemRow["category"] {
  const valid = new Set([
    "community", "core", "event-announcement", "meta-analysis",
    "news", "rules-update", "set-reveal", "strategy", "tournament-results", "video",
  ]);
  return valid.has(cat)
    ? cat as RawItemRow["category"] // eslint-disable-line @typescript-eslint/consistent-type-assertions -- validated via Set.has
    : "community";
}
