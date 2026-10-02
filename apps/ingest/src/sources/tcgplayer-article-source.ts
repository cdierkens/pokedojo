/**
 * TCGPlayer Infinite Articles source — discovers and fetches deck guides & strategy articles.
 *
 * Destination: BQ (source='tcgplayer', category=mapped, content_type='article')
 * Scheduler:   daily (9:30am UTC)
 * Discovery:   BrowserScraper fetches /pokemon/articles listing → cheerio parse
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

import { MERGE_KEYS } from "../bigquery/ingest.js";
import { stableContentHash } from "../bigquery/schema.js";
import { isOnTopic } from "../content-filter.js";
import { extractArticleBody, parseArticleListing } from "../tcgplayer/scraper.js";

// --- Constants ---

const LISTING_URL = "https://infinite.tcgplayer.com/pokemon/articles";

// --- Factory ---

/**
 * Create a TCGPlayer Infinite Articles source with injected dependencies.
 */
export const makeTcgplayerArticleSource = (deps: {
  bqIngest: BigQueryIngest;
  browserScraper: BrowserScraper;
}) =>
  createWatermarkedSource({
    discoverItems: (_ctx: WatermarkedDiscoverContext<unknown>) =>
      deps.browserScraper.scrapeWithContext("tcgplayer", LISTING_URL, {
        waitForSelector: "[data-testid='on-enter-navigate-card__base-link']",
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

        const url = typeof meta.url === "string" ? meta.url : `https://infinite.tcgplayer.com/article/${unit.id}`;
        const publishedAt = typeof meta.publishedAt === "string" ? meta.publishedAt : new Date().toISOString().slice(0, 10);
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

        const row: RawItemRow = {
          category: normalizeCategory(category),
          content_hash: hash,
          content_type: "article",
          ingested_at: new Date().toISOString(),
          metadata: articleMetadata,
          published_at: new Date(publishedAt).toISOString(),
          row_id: `tcgplayer:article:${unit.id}`,
          run_id: ctx.runId,
          source: "tcgplayer",
          source_item_id: unit.id,
          tags: [category],
          title,
        };

        const result = yield* deps.bqIngest
          .mergeItems([row], MERGE_KEYS)
          .pipe(
            Effect.mapError((e) => new WorkError(`BigQuery write failed: ${e.message}`, e)),
          );

        return { rowsWritten: result.mergedCount };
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
