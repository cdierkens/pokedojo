import * as S from "effect/Schema";
/**
 * BigQuery `raw_items` table schema and conversion functions.
 *
 * RawItemRow is the shape of a BigQuery row — lean 10-column schema.
 * Source-specific fields live in the `metadata` JSON blob.
 */
import { createHash } from "node:crypto";

import type { NewsletterItem } from "../adapters/newsletter-item.js";
import type { EnrichedNewsletterItem } from "../adapters/newsletter-item.js";

// BigQuery returns TIMESTAMP columns as BigQueryTimestamp objects ({ value: string })
// rather than plain strings. This schema handles both forms.
const BigQueryTimestampString = S.transform(
  S.Union(S.String, S.Struct({ value: S.String })),
  S.String,
  {
    decode: (input) => (typeof input === "string" ? input : input.value),
    encode: (s) => s,
  },
);

// --- BigQuery row schema ---

export const SourceLiteral = S.Literal(
  "limitless",
  "pokebeach",
  "pokegym",
  "pokemoncard",
  "pokemon-com",
  "pokemon-rules",
  "reddit",
  "rss",
  "tcgdex",
  "tcgplayer",
  "twitter",
  "youtube",
);

export const CategoryLiteral = S.Literal(
  "community",
  "core",
  "event-announcement",
  "meta-analysis",
  "news",
  "rules-update",
  "set-reveal",
  "strategy",
  "tournament-results",
  "video",
);

export const ContentTypeLiteral = S.Literal(
  "article",
  "card",
  "community_video",
  "deck_list",
  "matchup_baseline",
  "meta_snapshot",
  "post",
  "podcast",
  "rules_document",
  "set",
  "tournament_result",
  "transcript",
  "tweet",
  "vod_transcript",
);

export const RawItemRowSchema = S.Struct({
  category: CategoryLiteral,
  content_hash: S.String,
  content_type: ContentTypeLiteral,
  ingested_at: BigQueryTimestampString,
  metadata: S.NullOr(S.Unknown),
  published_at: S.NullOr(BigQueryTimestampString),
  row_id: S.String,
  run_id: S.String,
  source: SourceLiteral,
  source_item_id: S.String,
  tags: S.Array(S.String),
  title: S.String,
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

/**
 * Stable content hash for structured data (e.g. card payloads).
 * Sorts keys deterministically before hashing.
 */
export function stableContentHash(fields: Record<string, unknown>): string {
  const sorted = JSON.stringify(fields, Object.keys(fields).sort());
  return createHash("sha256").update(sorted).digest("hex");
}

/** Convert a BigQuery row back to a NewsletterItem (for the summarize pipeline) */
export function toNewsletterItem(row: RawItemRow): NewsletterItem {
  const meta = toRecord(row.metadata);
  const imageUrl =
    typeof meta.imageUrl === "string"
      ? meta.imageUrl
      : typeof meta.thumbnail_url === "string"
        ? meta.thumbnail_url
        : typeof meta.image_url === "string"
          ? meta.image_url
          : undefined;
  const summary = typeof meta.summary === "string" ? meta.summary : row.title;
  const canonicalUrl = resolveItemUrl(row, meta);
  const creatorName = typeof meta.channel_name === "string"
    ? meta.channel_name
    : typeof meta.author_handle === "string"
      ? `@${meta.author_handle}`
      : typeof meta.author_name === "string"
        ? meta.author_name
        : typeof meta.creatorName === "string"
          ? meta.creatorName
          : undefined;

  return {
    category: narrowCategory(row.category),
    creatorName,
    imageUrl,
    publishedAt: row.published_at ? String(row.published_at).slice(0, 10) : "",
    source: fromBqSource(row.source),
    sourceLabel: resolveSourceLabel(row, meta),
    summary,
    title: row.title,
    url: canonicalUrl,
  };
}

/** Convert an enriched adapter item to a BigQuery row */
export function toRawItemRow(
  item: EnrichedNewsletterItem,
  runId: string,
  contentType: RawItemRow["content_type"] = "article",
): RawItemRow {
  const canonical = normalizeUrl(item.url);
  const hash = contentHash(item.title, item.summary);
  const source = toBqSource(item.source);

  return {
    category: item.category,
    content_hash: hash,
    content_type: contentType,
    ingested_at: new Date().toISOString(),
    metadata: {
      canonicalUrl: canonical,
      comments: item.comments ?? null,
      creatorName: item.creatorName ?? null,
      imageUrl: item.imageUrl ?? null,
      originalUrl: item.url,
      score: item.score ?? null,
      sourceLabel: item.sourceLabel ?? null,
      summary: item.summary || null,
      views: item.views ?? null,
    },
    published_at: item.publishedAt ? new Date(item.publishedAt).toISOString() : null,
    row_id: `${source}:${item.sourceItemId}`,
    run_id: runId,
    source,
    source_item_id: item.sourceItemId,
    tags: item.tags ?? [],
    title: item.title,
  };
}

/** Map BQ source literal back to adapter source literal */
function fromBqSource(source: RawItemRow["source"]): NewsletterItem["source"] {
  const mapping: Record<RawItemRow["source"], NewsletterItem["source"]> = {
    "limitless": "limitless",
    "pokebeach": "pokebeach",
    "pokegym": "pokegym",
    "pokemon-com": "pokemon.com",
    "pokemon-rules": "pokemon.com",
    "pokemoncard": "pokemoncard",
    "reddit": "reddit",
    "rss": "rss",
    "tcgdex": "reddit", // tcgdex items (cards/sets) are excluded from newsletter via inputQuery
    "tcgplayer": "tcgplayer",
    "twitter": "twitter",
    "youtube": "youtube",
  };
  return mapping[source];
}

/** Narrow BQ category to newsletter category (drops "core" which is card-only) */
function narrowCategory(cat: RawItemRow["category"]): NewsletterItem["category"] {
  const valid: readonly NewsletterItem["category"][] = [
    "community", "event-announcement", "meta-analysis", "news",
    "rules-update", "set-reveal", "strategy", "tournament-results",
  ];
  const found = valid.find((c) => c === cat);
  return found ?? "news";
}

// --- Conversion functions ---

function resolveItemUrl(row: RawItemRow, meta: Record<string, unknown>): string {
  if (typeof meta.canonicalUrl === "string") return meta.canonicalUrl;
  if (typeof meta.source_url === "string") return meta.source_url;
  // Construct URLs from source_item_id for sources that don't store a full URL
  if (row.source === "youtube") {
    return `https://www.youtube.com/watch?v=${row.source_item_id}`;
  }
  if (row.source === "reddit") {
    return `https://reddit.com/r/pkmntcg/comments/${row.source_item_id}`;
  }
  return "";
}

/** Build a human-readable source label from metadata (e.g., "TrickyGym (YouTube)") */
function resolveSourceLabel(row: RawItemRow, meta: Record<string, unknown>): string | undefined {
  if (typeof meta.sourceLabel === "string" && meta.sourceLabel.length > 0) {
    return meta.sourceLabel;
  }
  // Prefer display name written at ingest time by the source
  if (typeof meta.sourceDisplayName === "string") {
    // For YouTube/Twitter, include creator name for specificity
    if (row.source === "youtube" && typeof meta.channel_name === "string") {
      return `${meta.channel_name} (${meta.sourceDisplayName})`;
    }
    if (row.source === "twitter" && typeof meta.author_handle === "string") {
      return `@${meta.author_handle} (${meta.sourceDisplayName})`;
    }
    return meta.sourceDisplayName;
  }
  // Legacy fallback for rows ingested before displayName was written
  if (row.source === "youtube" && typeof meta.channel_name === "string") {
    return `${meta.channel_name} (YouTube)`;
  }
  if (row.source === "twitter" && typeof meta.author_handle === "string") {
    return `@${meta.author_handle} (Twitter)`;
  }
  return LEGACY_SOURCE_LABELS[row.source];
}

/** Fallback labels for BQ rows ingested before sources wrote displayName to metadata */
const LEGACY_SOURCE_LABELS: Record<RawItemRow["source"], string> = {
  "limitless": "Limitless TCG",
  "pokebeach": "PokéBeach",
  "pokegym": "PokéGym",
  "pokemon-com": "Pokémon.com",
  "pokemon-rules": "Pokémon Rules",
  "pokemoncard": "PokémonCard.io",
  "reddit": "r/pkmntcg",
  "rss": "RSS",
  "tcgdex": "TCGdex",
  "tcgplayer": "TCGPlayer",
  "twitter": "Twitter",
  "youtube": "YouTube",
};

/** Parse JSON string, returning undefined on invalid input */
function safeJsonParse(json: string): unknown {
  // Use a validation check — JSON.parse only throws on malformed JSON,
  // but metadata from BQ is always valid JSON so this is safe
  return JSON.parse(json);
}

/** Map adapter source literal to BQ source literal */
function toBqSource(source: string): RawItemRow["source"] {
  if (source === "pokemon.com") return "pokemon-com";
  const validSources = ["reddit", "youtube", "limitless", "pokebeach", "pokemon-com", "tcgdex"] as const;
  const found = validSources.find((s) => s === source);
  return found ?? "reddit";
}

/** Safely convert unknown metadata to a string-keyed record */
function toRecord(value: unknown): Record<string, unknown> {
  const resolved = typeof value === "string" ? safeJsonParse(value) : value;
  if (resolved != null && typeof resolved === "object" && !Array.isArray(resolved)) {
    // eslint-disable-next-line @typescript-eslint/consistent-type-assertions
    return resolved as Record<string, unknown>;
  }
  return {};
}
