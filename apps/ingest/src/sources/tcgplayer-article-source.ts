/**
 * TCGplayer Content Articles source — discovers and fetches deck guides & strategy articles.
 *
 * Destination: BQ (source='tcgplayer', category=mapped, content_type='article')
 * Scheduler:   daily (9:30am UTC)
 * Discovery:   BrowserScraper fetches /content/pokemon/articles listing → cheerio parse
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
import { CARD_CONTAINER_SELECTOR, extractArticleBody, parseArticleListing } from "../tcgplayer/scraper.js";

// --- Constants ---

const LISTING_URL = "https://www.tcgplayer.com/content/pokemon/articles/";

// --- Factory ---

/**
 * Create a TCGplayer Content Articles source with injected dependencies.
 */
export const makeTcgplayerArticleSource = (deps: {
  bqIngest: BigQueryIngest;
  browserScraper: BrowserScraper;
}) =>
  createWatermarkedSource({
    discoverItems: (_ctx: WatermarkedDiscoverContext<unknown>) =>
      deps.browserScraper.scrapeWithContext("tcgplayer", LISTING_URL, {
        waitForSelector: CARD_CONTAINER_SELECTOR,
      }).pipe(
        Effect.map((result) => {
          const articles = parseArticleListing(result.html, 15);
          return articles.map((a): WorkUnit => ({
            id: a.uuid,
            metadata: {
              author: a.author,
              category: a.category,
              publishedAt: a.publishedAt,
              title: a.title,
              url: a.url,
            },
          }));
        }),
        Effect.mapError(
          (cause) =>
            new DiscoverError({
              cause,
              message: `Failed to discover TCGPlayer articles: ${cause instanceof Error ? cause.message : String(cause)}`,
              source: "tcgplayer-articles",
            }),
        ),
      ),

    displayName: "TCGPlayer",
    name: "tcgplayer-articles",

    work: (unit, ctx: WorkContext) =>
      Effect.gen(function* () {
        const meta =
          unit.metadata != null && typeof unit.metadata === "object"
            ? (unit.metadata as Record<string, unknown>) // eslint-disable-line @typescript-eslint/consistent-type-assertions -- narrowed via typeof
            : {};

        const title = typeof meta.title === "string" ? meta.title : unit.id;

        // Topic filter — skip off-topic content (non-Pokemon)
        const topicCheck = isOnTopic(title);
        if (!topicCheck.pass) {
          yield* Effect.logInfo(`Blocked off-topic article: "${title}" (reason: ${topicCheck.reason})`);
          return { rowsWritten: 0, skipped: "off-topic" };
        }

        const url = typeof meta.url === "string" ? meta.url : undefined;
        if (url === undefined) {
          // Every discovered unit carries its canonical URL. Without it the
          // fallback would be a bare /content/article/<uuid> shape that the
          // SPA does not serve, so fail loudly instead of writing a broken row.
          return yield* Effect.fail(
            new WorkError(`Missing article URL for work unit ${unit.id}`),
          );
        }
        const publishedAt = typeof meta.publishedAt === "string"
          ? parsePublishedTimestamp(meta.publishedAt)
          : undefined;
        const category = typeof meta.category === "string" ? meta.category : "news";

        // Fetch full article page via BrowserScraper
        const scrapeResult = yield* deps.browserScraper
          .scrapeWithContext("tcgplayer", url, {
            waitForSelector: "h1",
          })
          .pipe(
            Effect.mapError((e) => new WorkError(
              `Browser scrape failed for ${unit.id}: ${e._tag}`,
              e,
            )),
          );

        // Extract article body text
        const { author, bodyText, wordCount } = extractArticleBody(scrapeResult.html);

        // Skip very short articles (likely errors or paywalled)
        if (wordCount < 100) {
          yield* Effect.logInfo(`Skipped short article: "${title}" (${wordCount} words)`);
          return { rowsWritten: 0, skipped: "too-short" };
        }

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
          row_id: `tcgplayer:article:${unit.id}`,
          run_id: ctx.runId,
          source: "tcgplayer",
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
