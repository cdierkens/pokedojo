/**
 * pokemoncard.io Articles source — discovers articles and fetches full content.
 *
 * Destination: BQ (source='pokemoncard', category=mapped, content_type='article')
 * Scheduler:   manual (site is behind Cloudflare, needs browser)
 * Discovery:   BrowserScraper fetches /articles listing → cheerio parse
 * Work:        BrowserScraper fetches individual article → extract body text → BQ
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
import { extractArticleBody, parseArticleListing } from "../pokemoncard/scraper.js";

// --- Constants ---

const ARTICLES_URL = "https://pokemoncard.io/articles";

// --- Factory ---

/**
 * Create a pokemoncard.io Articles source with injected dependencies.
 */
export const makePokemonCardArticleSource = (deps: {
  bqIngest: BigQueryIngest;
  browserScraper: BrowserScraper;
}) =>
  createWatermarkedSource({
    discoverItems: (_ctx: WatermarkedDiscoverContext<unknown>) =>
      deps.browserScraper.scrapeWithContext("pokemoncard", ARTICLES_URL, {
        waitForSelector: "a[href*='/article/']",
      }).pipe(
        Effect.map((result) => {
          const articles = parseArticleListing(result.html, 12);
          return articles.map((a): WorkUnit => ({
            id: a.slug,
            metadata: {
              author: a.author,
              category: a.category,
              ...(a.publishedAt === undefined ? {} : { publishedAt: a.publishedAt }),
              title: a.title,
              url: a.url,
            },
          }));
        }),
        Effect.mapError(
          (cause) =>
            new DiscoverError({
              cause,
              message: `Failed to discover pokemoncard.io articles: ${cause instanceof Error ? cause.message : String(cause)}`,
              source: "pokemoncard-articles",
            }),
        ),
      ),

    displayName: "PokémonCard.io",
    name: "pokemoncard-articles",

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
          yield* Effect.logInfo(`Blocked off-topic article: "${title}" (reason: ${topicCheck.reason})`);
          return { rowsWritten: 0, skipped: "off-topic" };
        }

        const url = typeof meta.url === "string" ? meta.url : `https://pokemoncard.io/article/${unit.id}`;
        const publishedAt = typeof meta.publishedAt === "string"
          ? parsePublishedTimestamp(meta.publishedAt)
          : undefined;
        const category = typeof meta.category === "string" ? meta.category : "news";

        // Fetch full article page via BrowserScraper (handles Cloudflare)
        const scrapeResult = yield* deps.browserScraper
          .scrapeWithContext("pokemoncard", url, {
            waitForSelector: "article, .article-body, .article-content",
          })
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
          author: author ?? (typeof meta.author === "string" ? meta.author : undefined),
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
          row_id: `pokemoncard:article:${unit.id}`,
          run_id: ctx.runId,
          source: "pokemoncard",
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
