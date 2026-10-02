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

/** Items per work unit. One DML MERGE job covers the whole chunk. */
const RSS_BATCH_SIZE = 25;

/** Read the chunk of feed items carried by a work unit. */
function readChunk(unit: WorkUnit): readonly Record<string, unknown>[] {
  const raw = unit.metadata;
  const record: Record<string, unknown> = raw != null && typeof raw === "object" ? { ...raw } : {};
  const items = Array.isArray(record.items) ? record.items : [];
  return items.filter((i): i is Record<string, unknown> => i != null && typeof i === "object");
}

export const makeRssFeedsSource = (deps: {
  bqIngest: BigQueryIngest;
  config: RssFeedConfig;
}): Source =>
  createWatermarkedSource({
    discoverItems: (_ctx) =>
      Effect.gen(function* () {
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

        // One work unit per CHUNK of items, not per item. Each unit writes its
        // whole chunk in a single batched MERGE — one DML job per item meant
        // ~20s of scheduling overhead per row at ~37 items per run.
        // See docs/adr/0010-bigquery-upsert-write-path.md
        const allUnits: WorkUnit[] = [];
        for (let i = 0; i < candidates.length; i += RSS_BATCH_SIZE) {
          const items = candidates.slice(i, i + RSS_BATCH_SIZE);
          allUnits.push({
            id: hashUnitId(items.map((it) => String(it.itemId)).join("|")),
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
            source: "rss",
            source_item_id: sourceItemId,
            tags: [feedKey],
            title,
          });
        }

        if (rows.length === 0) {
          return { rowsWritten: 0 };
        }

        // One DML MERGE job for the whole chunk instead of one per item.
        const result = yield* deps.bqIngest
          .mergeItems(rows, MERGE_KEYS)
          .pipe(Effect.mapError((e) => new WorkError(`BQ write failed: ${e.message}`, e)));

        return { rowsWritten: result.mergedCount ?? rows.length };
      }),
  });
