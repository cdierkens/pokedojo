/**
 * rss-feeds source — generic RSS/Atom ingestion for a configured feed list.
 * Covers Substack strategy articles (full body via content:encoded) and
 * competitive meta podcasts (show notes + enclosure URL). Per-feed identity
 * is stored in metadata; all rows share BQ source='rss'.
 *
 * Destination: BQ (source='rss', category/content_type per feed config)
 * Scheduler:   pokedojo-rss-feeds-daily
 * Discovery:   Plain HTTP fetch of each feed URL → cheerio (xmlMode) parse
 * Work:        Extract body text from RSS-provided HTML → BQ
 */
import type {
  Source,
  WorkContext,
  WorkResult,
} from "@pokedojo/ingest-framework/src/source.js";
import type { WorkUnit } from "@pokedojo/ingest-framework/src/types.js";

import {
  createWatermarkedSource,
  DiscoverError,
  WorkError,
} from "@pokedojo/ingest-framework";
import { Effect } from "effect";
import { createHash } from "node:crypto";

import type { BigQueryIngest } from "../bigquery/ingest.js";
import type { RawItemRow } from "../bigquery/schema.js";

import { MERGE_KEYS } from "../bigquery/ingest.js";
import { stableContentHash } from "../bigquery/schema.js";
import { isOnTopic } from "../content-filter.js";
import { extractArticleBody } from "../pokegym/scraper.js";
import { parseRssFeed } from "../rss/parser.js";

// --- Config ---

export interface RssFeedConfig {
  readonly feeds: readonly {
    readonly category: RawItemRow["category"];
    readonly contentType: RawItemRow["content_type"];
    readonly feedKey: string;
    readonly feedName: string;
    readonly url: string;
  }[];
}

// --- Constants ---

const USER_AGENT = "Mozilla/5.0 (compatible; PokeDojo/1.0; +https://pokemon.dierkens.dev)";

// --- Helpers ---

/**
 * Hash an item's native id (guid/link) into a Firestore-safe unit id.
 * Raw URLs contain "//", which is invalid in Firestore document paths.
 */
function hashUnitId(id: string): string {
  return createHash("sha256").update(id).digest("hex");
}

// --- Factory ---

export const makeRssFeedsSource = (deps: {
  bqIngest: BigQueryIngest;
  config: RssFeedConfig;
}): Source =>
  createWatermarkedSource({
    discoverItems: (_ctx) =>
      Effect.gen(function* () {
        const allUnits: WorkUnit[] = [];

        for (const feed of deps.config.feeds) {
          const items = yield* Effect.tryPromise({
            catch: (cause) =>
              new DiscoverError({
                cause,
                message: `Failed to fetch or parse RSS feed ${feed.url}: ${cause instanceof Error ? cause.message : String(cause)}`,
                source: "rss-feeds",
              }),
            try: async () => {
              const res = await fetch(feed.url, {
                headers: { "User-Agent": USER_AGENT },
              });
              if (!res.ok) {
                return Promise.reject(new Error(`RSS fetch returned ${res.status}`));
              }
              return parseRssFeed(await res.text());
            },
          }).pipe(
            // A single dead feed shouldn't fail the whole run — skip + warn
            Effect.catchAll((e) =>
              Effect.logWarning(`[rss-feeds] ${e.message}`).pipe(Effect.as([])),
            ),
          );

          if (items.length === 0) {
            yield* Effect.logWarning(
              `[rss-feeds] feed "${feed.feedName}" (${feed.url}) returned 0 items`,
            );
          }

          for (const item of items) {
            const itemId = item.guid ?? item.link;
            allUnits.push({
              id: hashUnitId(itemId),
              metadata: {
                author: item.author,
                contentHtml: item.contentHtml,
                enclosureUrl: item.enclosureUrl,
                feedKey: feed.feedKey,
                feedName: feed.feedName,
                itemId,
                link: item.link,
                publishedAt: item.publishedAt,
                title: item.title,
              },
            });
          }
        }

        return allUnits;
      }),

    displayName: "RSS",
    name: "rss-feeds",

    work: (unit: WorkUnit, ctx: WorkContext): Effect.Effect<WorkResult, WorkError> =>
      Effect.gen(function* () {
        const meta =
          unit.metadata != null && typeof unit.metadata === "object"
            ? (unit.metadata as Record<string, unknown>) // eslint-disable-line @typescript-eslint/consistent-type-assertions -- narrowed via typeof
            : {};

        const feedKey = typeof meta.feedKey === "string" ? meta.feedKey : "";
        const feed = deps.config.feeds.find((f) => f.feedKey === feedKey);
        if (!feed) {
          return yield* Effect.fail(new WorkError(`Unknown feed key "${feedKey}" for unit ${unit.id}`));
        }

        const title = typeof meta.title === "string" ? meta.title : unit.id;

        const topicCheck = isOnTopic(title);
        if (!topicCheck.pass) {
          yield* Effect.logInfo(`Blocked off-topic item: "${title}" (reason: ${topicCheck.reason})`);
          return { rowsWritten: 0, skipped: "off-topic" };
        }

        const contentHtml = typeof meta.contentHtml === "string" ? meta.contentHtml : "";
        const { bodyText, wordCount } = extractArticleBody(contentHtml);

        const link = typeof meta.link === "string" ? meta.link : unit.id;
        const sourceItemId = typeof meta.itemId === "string" ? meta.itemId : unit.id;
        const author = typeof meta.author === "string" ? meta.author : undefined;
        const enclosureUrl = typeof meta.enclosureUrl === "string" ? meta.enclosureUrl : null;
        const feedName = typeof meta.feedName === "string" ? meta.feedName : feedKey;
        const publishedAt = typeof meta.publishedAt === "string"
          ? meta.publishedAt
          : new Date().toISOString();

        const rssMetadata = {
          author,
          body_text: bodyText,
          enclosure_url: enclosureUrl,
          feed_key: feedKey,
          feed_name: feedName,
          source_url: link,
          word_count: wordCount,
        };

        const hash = stableContentHash(rssMetadata);

        const row: RawItemRow = {
          category: feed.category,
          content_hash: hash,
          content_type: feed.contentType,
          ingested_at: new Date().toISOString(),
          metadata: rssMetadata,
          published_at: publishedAt,
          row_id: `rss:${sourceItemId}`,
          run_id: ctx.runId,
          source: "rss",
          source_item_id: sourceItemId,
          tags: [feedKey],
          title,
        };

        const result = yield* deps.bqIngest
          .mergeItems([row], MERGE_KEYS)
          .pipe(Effect.mapError((e) => new WorkError(`BQ write failed: ${e.message}`, e)));

        return { rowsWritten: result.mergedCount };
      }),
  });
