/**
 * PokeGym Articles source — discovers articles from the RSS feed and writes
 * their content directly to BigQuery. RSS-only: the feed embeds full post HTML
 * in `<content:encoded>`, so no follow-up page fetch is needed.
 *
 * Destination: BQ (source='pokegym', category=inferred, content_type='article')
 * Scheduler:   pokedojo-pokegym-articles-daily
 * Discovery:   Plain HTTP fetch of /feed/ → cheerio (xmlMode) parse
 * Work:        Extract body text from RSS-provided HTML → BQ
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

import { MERGE_KEYS } from "../bigquery/ingest.js";
import { stableContentHash } from "../bigquery/schema.js";
import { isOnTopic } from "../content-filter.js";
import { discoverArticles, extractArticleBody, inferCategory } from "../pokegym/scraper.js";

// --- Factory ---

/**
 * Create a PokeGym Articles source with an injected BigQuery writer.
 * No browser scraper needed — RSS feed serves full post HTML.
 */
export const makePokeGymArticleSource = (deps: {
  bqIngest: BigQueryIngest;
}) =>
  createWatermarkedSource({
    discoverItems: (_ctx: WatermarkedDiscoverContext<unknown>) =>
      Effect.tryPromise({
        catch: (cause) =>
          new DiscoverError({
            cause,
            message: `Failed to discover PokeGym articles: ${cause instanceof Error ? cause.message : String(cause)}`,
            source: "pokegym-articles",
          }),
        try: async () => {
          const { articles, statusCode } = await discoverArticles({ maxResults: 20 });

          if (statusCode !== 200) {
            return [];
          }

          return articles.map((a): WorkUnit => ({
            id: a.slug,
            metadata: {
              author: a.author,
              bodyHtml: a.bodyHtml,
              category: a.category,
              publishedAt: a.publishedAt,
              tags: a.tags,
              title: a.title,
              url: a.url,
            },
          }));
        },
      }),

    displayName: "PokéGym",
    name: "pokegym-articles",

    work: (unit, ctx: WorkContext) =>
      Effect.gen(function* () {
        const meta = unit.metadata != null && typeof unit.metadata === "object"
          ? unit.metadata as Record<string, unknown> // eslint-disable-line @typescript-eslint/consistent-type-assertions -- narrowed via typeof
          : {};

        const url = typeof meta.url === "string" ? meta.url : `https://pokegym.net/?p=${unit.id}`;
        const title = typeof meta.title === "string" ? meta.title : unit.id;

        const topicCheck = isOnTopic(title);
        if (!topicCheck.pass) {
          yield* Effect.logInfo(`Blocked off-topic article: "${title}" (reason: ${topicCheck.reason})`);
          return { rowsWritten: 0, skipped: "off-topic" };
        }

        const rssTags = Array.isArray(meta.tags)
          ? meta.tags.filter((t): t is string => typeof t === "string")
          : [];
        const publishedAt = typeof meta.publishedAt === "string" ? meta.publishedAt : new Date().toISOString().slice(0, 10);
        const category = typeof meta.category === "string" ? meta.category : inferCategory(title, rssTags);
        const author = typeof meta.author === "string" ? meta.author : undefined;
        const bodyHtml = typeof meta.bodyHtml === "string" ? meta.bodyHtml : "";

        const { bodyText, wordCount } = extractArticleBody(bodyHtml);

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
          row_id: `pokegym:article:${unit.id}`,
          run_id: ctx.runId,
          source: "pokegym",
          source_item_id: unit.id,
          tags: rssTags.length > 0 ? rssTags : [category],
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
