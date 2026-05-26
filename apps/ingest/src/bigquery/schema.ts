import * as S from "effect/Schema";
/**
 * BigQuery `raw_items` table schema and conversion functions.
 *
 * RawItemRow is the shape of a BigQuery row.
 * Conversion functions map between adapter types and BQ rows.
 */
import { createHash } from "node:crypto";

import type { NewsletterItem } from "../adapters/newsletter-item.js";
import type { EnrichedNewsletterItem } from "../adapters/newsletter-item.js";

// --- BigQuery row schema ---

export const SourceLiteral = S.Literal(
  "reddit",
  "youtube",
  "limitless",
  "pokebeach",
  "pokemon-com",
);

export const CategoryLiteral = S.Literal(
  "community",
  "event-announcement",
  "meta-analysis",
  "news",
  "rules-update",
  "set-reveal",
  "strategy",
  "tournament-results",
);

export const RawItemRowSchema = S.Struct({
  canonical_url: S.String,
  category: CategoryLiteral,
  comments: S.NullOr(S.Number),
  content_hash: S.String,
  image_url: S.NullOr(S.String),
  ingested_at: S.String,
  metadata: S.NullOr(S.Unknown),
  original_url: S.String,
  published_at: S.String,
  row_id: S.String,
  run_id: S.String,
  score: S.NullOr(S.Number),
  source: SourceLiteral,
  source_item_id: S.String,
  summary: S.NullOr(S.String),
  tags: S.Array(S.String),
  title: S.String,
  views: S.NullOr(S.Number),
});

export type RawItemRow = S.Schema.Type<typeof RawItemRowSchema>;

// --- Helpers ---

/** SHA-256 content hash for edit detection */
export function contentHash(title: string, summary: string): string {
  return createHash("sha256").update(`${title}\n${summary}`).digest("hex");
}

/** Normalize a URL for deduplication (lowercase host, strip tracking params, no trailing slash) */
export function normalizeUrl(url: string): string {
  if (!URL.canParse(url)) return url;
  const u = new URL(url);
  u.hostname = u.hostname.toLowerCase();
  // Remove common tracking params
  const tracking = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "ref", "fbclid"];
  for (const param of tracking) {
    u.searchParams.delete(param);
  }
  // Remove trailing slash (except for root)
  let normalized = u.toString();
  if (normalized.endsWith("/") && u.pathname !== "/") {
    normalized = normalized.slice(0, -1);
  }
  return normalized;
}

/** Convert a BigQuery row back to a NewsletterItem (for the summarize pipeline) */
export function toNewsletterItem(row: RawItemRow): NewsletterItem {
  return {
    category: row.category,
    imageUrl: row.image_url ?? undefined,
    publishedAt: row.published_at.slice(0, 10),
    source: fromBqSource(row.source),
    summary: row.summary ?? row.title,
    title: row.title,
    url: row.canonical_url,
  };
}

/** Convert an enriched adapter item to a BigQuery row */
export function toRawItemRow(
  item: EnrichedNewsletterItem,
  runId: string,
): RawItemRow {
  const canonical = normalizeUrl(item.url);
  const hash = contentHash(item.title, item.summary);
  const source = toBqSource(item.source);

  return {
    canonical_url: canonical,
    category: item.category,
    comments: item.comments ?? null,
    content_hash: hash,
    image_url: item.imageUrl ?? null,
    ingested_at: new Date().toISOString(),
    metadata: null,
    original_url: item.url,
    published_at: new Date(item.publishedAt).toISOString(),
    row_id: `${source}:${item.sourceItemId}:${runId}`,
    run_id: runId,
    score: item.score ?? null,
    source,
    source_item_id: item.sourceItemId,
    summary: item.summary || null,
    tags: item.tags ?? [],
    title: item.title,
    views: item.views ?? null,
  };
}

// --- Conversion functions ---

/** Map BQ source literal back to adapter source literal */
function fromBqSource(source: RawItemRow["source"]): NewsletterItem["source"] {
  if (source === "pokemon-com") return "pokemon.com";
  return source;
}

/** Map adapter source literal to BQ source literal */
function toBqSource(source: string): RawItemRow["source"] {
  if (source === "pokemon.com") return "pokemon-com";
  const validSources = ["reddit", "youtube", "limitless", "pokebeach", "pokemon-com"] as const;
  const found = validSources.find((s) => s === source);
  return found ?? "reddit";
}
