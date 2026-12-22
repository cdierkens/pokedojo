/**
 * PokeBeach Articles source — discovers articles from the homepage and
 * fetches full article body via BrowserScraper (Cloudflare bypass).
 *
 * Destination: BQ (source='pokebeach', category=inferred, content_type='article')
 * Scheduler:   pokedojo-pokebeach-articles-daily (PAUSED — requires local Chrome)
 * Discovery:   BrowserScraper.scrapeWithContext("pokebeach", homepage) → cheerio parse article links
 *              (PokeBeach's WAF blocks plain HTTP fetch — discovery must go through the browser)
 * Work:        BrowserScraper.scrapeWithContext("pokebeach", url) → extract body text
 */
import type { WorkContext } from "@pokedojo/ingest-framework/src/source.js";
import type { WorkUnit } from "@pokedojo/ingest-framework/src/types.js";

import {
  createWatermarkedSource,
  DiscoverError,
  type WatermarkedDiscoverContext,
  WorkError,
} from "@pokedojo/ingest-framework";
import { Effect } from "effect";

import type { BigQueryIngest } from "../bigquery/ingest.js";
import type { RawItemRow } from "../bigquery/schema.js";
import type { BrowserScraper } from "../browser-scrape.js";

import { parsePublishedTimestamp } from "../article-date.js";
import { stableContentHash } from "../bigquery/schema.js";
import { isOnTopic } from "../content-filter.js";
import { extractArticleBody, inferCategory, parseArticleListing, POKEBEACH_HOME } from "../pokebeach/scraper.js";

// --- Factory ---

/**
 * Create a PokeBeach Articles source with injected BigQuery writer and BrowserScraper.
 */
export const makePokeBeachArticleSource = (deps: {
  bqIngest: BigQueryIngest;
  browserScraper: BrowserScraper;
}) =>
  createWatermarkedSource({
    discoverItems: (_ctx: WatermarkedDiscoverContext<unknown>) =>
      Effect.gen(function* () {
        // Discover via BrowserScraper — PokeBeach's WAF blocks plain HTTP fetch
        const result = yield* deps.browserScraper
          .scrapeWithContext("pokebeach", POKEBEACH_HOME)
          .pipe(
            Effect.mapError((cause) =>
              new DiscoverError({
                cause,
                message: `Failed to load PokeBeach homepage: ${cause._tag}`,
                source: "pokebeach-articles",
              }),
            ),
          );

        if (result.statusCode !== 200) {
          return yield* Effect.fail(
            new DiscoverError({
              cause: result,
              message: `PokeBeach homepage returned HTTP ${result.statusCode}`,
              source: "pokebeach-articles",
            }),
          );
        }

        const articles = parseArticleListing(result.html, 20);

        return articles.map((a): WorkUnit => ({
          id: a.slug,
          metadata: {
            category: a.category,
            ...(a.publishedAt === undefined ? {} : { publishedAt: a.publishedAt }),
            title: a.title,
            url: a.url,
          },
        }));
      }),

    displayName: "PokéBeach",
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
        const { author, bodyText, publishedAt: pagePublishedAt, wordCount } = extractArticleBody(scrapeResult.html);

        // Prefer the article page timestamp; fall back to discovery's listing date.
        const discoveredPublishedAt = typeof meta.publishedAt === "string" ? meta.publishedAt : undefined;
        const publishedAt = pagePublishedAt ?? parsePublishedTimestamp(discoveredPublishedAt);

        // Build metadata for BQ
        const articleMetadata = {
          author,
          body_text: bodyText,
          source_url: url,
          word_count: wordCount,
        };

        const hash = stableContentHash(articleMetadata);

        if (publishedAt === undefined) {
          yield* Effect.logWarning(
            `No parseable publish date for ${unit.id}; writing published_at=null`,
          );
        }

        const row: RawItemRow = {
          category: normalizeCategory(category),
          content_hash: hash,
          content_type: "article",
          ingested_at: new Date().toISOString(),
          metadata: articleMetadata,
          published_at: publishedAt ?? null,
          row_id: `pokebeach:article:${unit.id}`,
          run_id: ctx.runId,
          source: "pokebeach",
          source_item_id: unit.id,
          tags: [category],
          title,
        };

        const result = yield* deps.bqIngest
          .appendItems([row])
          .pipe(
            Effect.mapError((e) => new WorkError(`BigQuery write failed: ${e.message}`, e)),
          );

        return { rowsWritten: result.appendedCount };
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
