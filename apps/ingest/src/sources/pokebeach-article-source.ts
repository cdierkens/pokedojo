/**
 * PokeBeach Articles source — discovers articles from the homepage and
 * fetches full article body via BrowserScraper (Cloudflare bypass).
 *
 * Destination: BQ (source='pokebeach', category=inferred, content_type='article')
 * Scheduler:   pokedojo-pokebeach-articles-daily (PAUSED — requires local Chrome)
 * Discovery:   Plain HTTP fetch of homepage → cheerio parse article links
 * Work:        BrowserScraper.scrapeWithContext("pokebeach", url) → extract body text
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
import { discoverArticles, extractArticleBody, inferCategory } from "../pokebeach/scraper.js";

// --- Watermark shape ---

interface PokeBeachArticleWatermark {
  readonly processedSlugs: readonly string[];
  readonly syncedAt: string;
}

// --- Module-level state for discovery metadata ---

let lastDiscoveredSlugs: string[] = [];

// --- Factory ---

/**
 * Create a PokeBeach Articles source with injected BigQuery writer and BrowserScraper.
 */
export const makePokeBeachArticleSource = (deps: {
  bqIngest: BigQueryIngest;
  browserScraper: BrowserScraper;
}): Source => ({
  computeWatermark: (ctx: WatermarkContext) => {
    const prevWatermark = ctx.run.watermark as PokeBeachArticleWatermark | undefined; // eslint-disable-line @typescript-eslint/consistent-type-assertions -- opaque watermark from previous run
    const discoveredSlugs = Array.isArray(ctx.run.metadata?.discoveredSlugs)
      ? (ctx.run.metadata.discoveredSlugs as string[]) // eslint-disable-line @typescript-eslint/consistent-type-assertions -- array from getDiscoveryMetadata
      : [];

    return Effect.succeed({
      processedSlugs: [
        ...(prevWatermark?.processedSlugs ?? []),
        ...discoveredSlugs,
      ],
      syncedAt: new Date().toISOString(),
    });
  },

  discover: (ctx: DiscoverContext<unknown>) =>
    Effect.tryPromise({
      catch: (cause) =>
        new DiscoverError({
          cause,
          message: `Failed to discover PokeBeach articles: ${cause instanceof Error ? cause.message : String(cause)}`,
          source: "pokebeach-articles",
        }),
      try: async () => {
        const { articles, statusCode } = await discoverArticles({ maxResults: 20 });

        if (statusCode !== 200) {
          return [];
        }

        // Extract watermark from last run
        const watermark = ctx.lastRun?.watermark as PokeBeachArticleWatermark | undefined; // eslint-disable-line @typescript-eslint/consistent-type-assertions -- opaque watermark
        const processedSlugs = new Set(watermark?.processedSlugs ?? []);

        const units = articles
          .filter((a) => !processedSlugs.has(a.slug))
          .map((a) => ({
            id: a.slug,
            metadata: {
              category: a.category,
              publishedAt: a.publishedAt,
              title: a.title,
              url: a.url,
            },
          }));

        lastDiscoveredSlugs = units.map((u) => u.id);
        return units;
      },
    }),

  getDiscoveryMetadata: () => ({ discoveredSlugs: [...lastDiscoveredSlugs] }),

  name: "pokebeach-articles",

  work: (unit, ctx: WorkContext) =>
    Effect.gen(function* () {
      const meta = unit.metadata != null && typeof unit.metadata === "object"
        ? unit.metadata as Record<string, unknown> // eslint-disable-line @typescript-eslint/consistent-type-assertions -- narrowed via typeof
        : {};

      const url = typeof meta.url === "string" ? meta.url : `https://www.pokebeach.com/2026/01/${unit.id}`;
      const title = typeof meta.title === "string" ? meta.title : unit.id;

      // Topic filter — skip off-topic content
      const topicCheck = isOnTopic(title);
      if (!topicCheck.pass) {
        yield* Effect.logInfo(`Blocked off-topic article: "${title}" (reason: ${topicCheck.reason})`);
        return { rowsWritten: 0, skipped: "off-topic" };
      }

      const publishedAt = typeof meta.publishedAt === "string" ? meta.publishedAt : new Date().toISOString().slice(0, 10);
      const category = typeof meta.category === "string" ? meta.category : inferCategory(title);

      // Fetch full article page via BrowserScraper (handles Cloudflare)
      const scrapeResult = yield* deps.browserScraper
        .scrapeWithContext("pokebeach", url)
        .pipe(
          Effect.mapError((e) => new WorkError(
            `Browser scrape failed for ${unit.id}: ${e._tag}`,
            e,
          )),
        );

      // Extract article body text from scraped HTML
      const { author, bodyText, wordCount } = extractArticleBody(scrapeResult.html);

      // Build metadata for BQ
      const articleMetadata = {
        author,
        body_text: bodyText,
        source_url: url,
        word_count: wordCount,
      };

      const hash = stableContentHash(articleMetadata);

      const row: RawItemRow = {
        category: normalizeCategory(category),
        content_hash: hash,
        content_type: "article",
        ingested_at: new Date().toISOString(),
        metadata: articleMetadata,
        published_at: new Date(publishedAt).toISOString(),
        row_id: `pokebeach:article:${unit.id}:${ctx.runId}`,
        run_id: ctx.runId,
        source: "pokebeach",
        source_item_id: unit.id,
        tags: [category],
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
    : "news";
}
