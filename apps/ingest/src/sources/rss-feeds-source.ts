/**
 * rss-feeds source — generic RSS/Atom ingestion for a configured feed list.
 * Covers Substack strategy articles (full body via content:encoded) and
 * competitive meta podcasts (show notes + enclosure URL). Per-feed identity
 * is stored in metadata; all rows share BQ source='rss'.
 *
 * Destination: BQ (source='rss', category/content_type per feed config)
 * Scheduler:   pokedojo-rss-feeds-daily
 * Discovery:   Plain HTTP fetch of each feed URL → cheerio (xmlMode) parse;
 *              filters items already present in BigQuery by content type before
 *              batching, with unit ids keyed by (content type, item id).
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

import type { BigQueryClient } from "../bigquery/client.js";
import type { BigQueryIngest } from "../bigquery/ingest.js";
import type { RawItemRow } from "../bigquery/schema.js";

import { readLatestRawItems } from "../bigquery/reader.js";
import { stableContentHash } from "../bigquery/schema.js";
import { isOnTopic } from "../content-filter.js";
import { extractArticleBody } from "../pokegym/scraper.js";
import { parseRssFeed } from "../rss/parser.js";

// --- Config ---

export interface RssFeedConfig {
  readonly feeds: readonly {
    readonly category: RawItemRow["category"];
    readonly contentType: RssFeedContentType;
    readonly feedKey: string;
    readonly feedName: string;
    readonly url: string;
  }[];
}

// --- Constants ---

const USER_AGENT = "Mozilla/5.0 (compatible; PokeDojo/1.0; +https://pokemon.dierkens.dev)";
/** Upper bound for existing RSS item identities loaded from BigQuery. */
const EXISTING_RSS_LOOKUP_LIMIT = 100_000;

/**
 * Raw-item identity for RSS rows. The discovery lookup and work() row writer
 * share this; feed configs are constrained to the supported content types.
 */
const RSS_ITEM_IDENTITY = {
  contentTypes: ["article", "podcast"],
  source: "rss",
} as const;
/** Existing RSS item ids keyed by content_type (full raw_items identity minus source). */
export type ExistingRssItemIds = ReadonlyMap<string, ReadonlySet<string>>;
export type RssFeedContentType = (typeof RSS_ITEM_IDENTITY.contentTypes)[number];

// --- Helpers ---

/**
 * Hash an item's native id (guid/link) into a Firestore-safe unit id.
 * Raw URLs contain "//", which is invalid in Firestore document paths.
 */
function hashUnitId(id: string): string {
  return createHash("sha256").update(id).digest("hex");
}

function rssUnitIdentityKey(
  item: Record<string, unknown>,
  feeds: RssFeedConfig["feeds"],
): string {
  const feedKey = typeof item.feedKey === "string" ? item.feedKey : "";
  const contentType = feeds.find((feed) => feed.feedKey === feedKey)?.contentType ?? "";
  return JSON.stringify([contentType, String(item.itemId)]);
}

// --- Factory ---

/** Items per work unit. One append covers the whole chunk. */
const RSS_BATCH_SIZE = 25;

/** Read the chunk of feed items carried by a work unit. */
function readChunk(unit: WorkUnit): readonly Record<string, unknown>[] {
  const raw = unit.metadata;
  const record: Record<string, unknown> = raw != null && typeof raw === "object" ? { ...raw } : {};
  const items = Array.isArray(record.items) ? record.items : [];
  return items.filter((i): i is Record<string, unknown> => i != null && typeof i === "object");
}

export const loadExistingRssItemIds = (
  client: BigQueryClient,
): Effect.Effect<ExistingRssItemIds, DiscoverError> =>
  readLatestRawItems(client, {
    limit: EXISTING_RSS_LOOKUP_LIMIT,
    slice: {
      contentTypes: [...RSS_ITEM_IDENTITY.contentTypes],
      sources: [RSS_ITEM_IDENTITY.source],
    },
  }).pipe(
    Effect.map((rows) => {
      const byContentType = new Map<string, Set<string>>();
      for (const row of rows) {
        const ids = byContentType.get(row.content_type) ?? new Set<string>();
        ids.add(row.source_item_id);
        byContentType.set(row.content_type, ids);
      }
      return byContentType;
    }),
    Effect.mapError(
      (cause) =>
        new DiscoverError({
          cause,
          message: `Failed to load existing RSS item identities: ${cause.message}`,
          source: "rss-feeds",
        }),
    ),
  );

export const makeRssFeedsSource = (deps: {
  bqIngest: BigQueryIngest;
  config: RssFeedConfig;
  existingItemIds: () => Effect.Effect<ExistingRssItemIds, DiscoverError>;
}): Source =>
  createWatermarkedSource({
    discoverItems: (_ctx) =>
      Effect.gen(function* () {
        const existingItemIds = yield* deps.existingItemIds();
        const candidates: Record<string, unknown>[] = [];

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
            candidates.push({
              author: item.author,
              contentHtml: item.contentHtml,
              enclosureUrl: item.enclosureUrl,
              feedKey: feed.feedKey,
              feedName: feed.feedName,
              itemId,
              link: item.link,
              publishedAt: item.publishedAt,
              title: item.title,
            });
          }
        }

        // One work unit per CHUNK of new items, not per item. Existing items
        // are filtered by full identity before chunking so a new item never
        // shifts old chunks.
        const newCandidates = candidates.filter((candidate) => {
          const itemId = candidate.itemId;
          const feedKey = candidate.feedKey;
          if (typeof itemId !== "string" || typeof feedKey !== "string") return true;
          const feed = deps.config.feeds.find((f) => f.feedKey === feedKey);
          if (!feed) return true;
          return !(existingItemIds.get(feed.contentType)?.has(itemId) ?? false);
        });
        const allUnits: WorkUnit[] = [];
        for (let i = 0; i < newCandidates.length; i += RSS_BATCH_SIZE) {
          const items = newCandidates.slice(i, i + RSS_BATCH_SIZE);
          allUnits.push({
            id: hashUnitId(items.map((item) => rssUnitIdentityKey(item, deps.config.feeds)).join("|")),
            metadata: { items },
          });
        }

        return allUnits;
      }),

    displayName: "RSS",
    name: "rss-feeds",

    work: (unit: WorkUnit, ctx: WorkContext): Effect.Effect<WorkResult, WorkError> =>
      Effect.gen(function* () {
        const items = readChunk(unit);
        const rows: RawItemRow[] = [];

        for (const item of items) {
          const feedKey = typeof item.feedKey === "string" ? item.feedKey : "";
          const feed = deps.config.feeds.find((f) => f.feedKey === feedKey);
          if (!feed) {
            return yield* Effect.fail(
              new WorkError(`Unknown feed key "${feedKey}" for unit ${unit.id}`),
            );
          }

          const title = typeof item.title === "string" ? item.title : unit.id;

          // Topic filter — skip off-topic content. One bad item must not
          // discard the rest of the chunk batched alongside it.
          const topicCheck = isOnTopic(title);
          if (!topicCheck.pass) {
            yield* Effect.logInfo(`Blocked off-topic item: "${title}" (reason: ${topicCheck.reason})`);
            continue;
          }

          const contentHtml = typeof item.contentHtml === "string" ? item.contentHtml : "";
          const { bodyText, wordCount } = extractArticleBody(contentHtml);

          const link = typeof item.link === "string" ? item.link : unit.id;
          const sourceItemId = typeof item.itemId === "string" ? item.itemId : unit.id;
          const author = typeof item.author === "string" ? item.author : undefined;
          const enclosureUrl = typeof item.enclosureUrl === "string" ? item.enclosureUrl : null;
          const feedName = typeof item.feedName === "string" ? item.feedName : feedKey;
          const publishedAt = typeof item.publishedAt === "string"
            ? item.publishedAt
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

          rows.push({
            category: feed.category,
            content_hash: stableContentHash(rssMetadata),
            content_type: feed.contentType,
            ingested_at: new Date().toISOString(),
            metadata: rssMetadata,
            published_at: publishedAt,
            row_id: `rss:${sourceItemId}`,
            run_id: ctx.runId,
            source: RSS_ITEM_IDENTITY.source,
            source_item_id: sourceItemId,
            tags: [feedKey],
            title,
          });
        }

        if (rows.length === 0) {
          return { rowsWritten: 0 };
        }

        // One append for the whole chunk instead of one per item.
        const result = yield* deps.bqIngest
          .appendItems(rows)
          .pipe(Effect.mapError((e) => new WorkError(`BQ write failed: ${e.message}`, e)));

        return { rowsWritten: result.appendedCount };
      }),
  });
