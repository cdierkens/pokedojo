/**
 * Pokemon News source — discovers articles from the /us/pokemon-news/ listing
 * page using BrowserScraper (Imperva WAF bypass).
 *
 * Destination: BQ (source='pokemon-com', category=inferred, content_type='article')
 * Scheduler:   pokedojo-pokemon-news-daily (PAUSED — requires local Chrome)
 * Discovery:   BrowserScraper loads listing → cheerio parse article metadata
 * Work:        Write discovered metadata directly to BigQuery (no secondary scrape needed)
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
import { parseNewsPage, POKEMON_DISCOVERY_URLS } from "../pokemon-com/scraper.js";

// --- Watermark shape ---

interface PokemonNewsWatermark {
  readonly processedSlugs: readonly string[];
  readonly syncedAt: string;
}

// --- Module-level state for discovery metadata ---

let lastDiscoveredSlugs: string[] = [];

// --- Factory ---

/**
 * Create a Pokemon News source with injected BigQuery writer and BrowserScraper.
 */
export const makePokemonNewsSource = (deps: {
  bqIngest: BigQueryIngest;
  browserScraper: BrowserScraper;
}): Source => ({
  computeWatermark: (ctx: WatermarkContext) => {
    const prevWatermark = ctx.run.watermark as PokemonNewsWatermark | undefined; // eslint-disable-line @typescript-eslint/consistent-type-assertions -- opaque watermark from previous run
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
    Effect.gen(function* () {
      // Scrape all discovery URLs (news listing + strategy)
      const allArticles: ReturnType<typeof parseNewsPage> = [];

      for (const url of POKEMON_DISCOVERY_URLS) {
        const scrapeResult = yield* deps.browserScraper
          .scrapeWithContext("pokemon", url)
          .pipe(
            Effect.mapError((cause) =>
              new DiscoverError({
                cause,
                message: `Failed to load ${url}: ${cause._tag}`,
                source: "pokemon-news",
              }),
            ),
          );

        if (scrapeResult.statusCode === 200) {
          allArticles.push(...parseNewsPage(scrapeResult.html));
        }
      }

      // Deduplicate across pages (same slug can appear on both)
      const seen = new Set<string>();
      const articles = allArticles.filter((a) => {
        if (seen.has(a.slug)) return false;
        seen.add(a.slug);
        return true;
      });

      // Filter out already-processed slugs
      const watermark = ctx.lastRun?.watermark as PokemonNewsWatermark | undefined; // eslint-disable-line @typescript-eslint/consistent-type-assertions -- opaque watermark
      const processedSlugs = new Set(watermark?.processedSlugs ?? []);

      const units = articles
        .filter((a) => !processedSlugs.has(a.slug))
        .map((a) => ({
          id: a.slug,
          metadata: {
            category: a.category,
            imageUrl: a.imageUrl,
            publishedAt: a.publishedAt,
            summary: a.summary,
            title: a.title,
            url: a.url,
          },
        }));

      lastDiscoveredSlugs = units.map((u) => u.id);
      return units;
    }),

  getDiscoveryMetadata: () => ({ discoveredSlugs: [...lastDiscoveredSlugs] }),

  name: "pokemon-news",

  work: (unit, ctx: WorkContext) =>
    Effect.gen(function* () {
      const meta = unit.metadata != null && typeof unit.metadata === "object"
        ? unit.metadata as Record<string, unknown> // eslint-disable-line @typescript-eslint/consistent-type-assertions -- narrowed via typeof
        : {};

      const url = typeof meta.url === "string" ? meta.url : `https://www.pokemon.com/us/pokemon-news/${unit.id}`;
      const title = typeof meta.title === "string" ? meta.title : unit.id;

      // Topic filter — skip off-topic content
      const topicCheck = isOnTopic(title);
      if (!topicCheck.pass) {
        yield* Effect.logInfo(`Blocked off-topic news: "${title}" (reason: ${topicCheck.reason})`);
        return { rowsWritten: 0, skipped: "off-topic" };
      }

      const publishedAt = typeof meta.publishedAt === "string" ? meta.publishedAt : new Date().toISOString().slice(0, 10);
      const category = typeof meta.category === "string" ? meta.category : "news";
      const summary = typeof meta.summary === "string" ? meta.summary : title;
      const imageUrl = typeof meta.imageUrl === "string" ? meta.imageUrl : undefined;

      const articleMetadata = {
        image_url: imageUrl,
        source_url: url,
        summary,
      };

      const hash = stableContentHash(articleMetadata);

      const row: RawItemRow = {
        category: normalizeCategory(category),
        content_hash: hash,
        content_type: "article",
        ingested_at: new Date().toISOString(),
        metadata: articleMetadata,
        published_at: new Date(publishedAt).toISOString(),
        row_id: `pokemon-com:news:${unit.id}:${ctx.runId}`,
        run_id: ctx.runId,
        source: "pokemon-com",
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
