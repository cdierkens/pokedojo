/**
 * Newsletter content item schema — the shared shape for all ingested items
 * regardless of source. Each adapter produces these.
 */
import * as S from "effect/Schema";

export const NewsletterItemSchema = S.Struct({
  /** Content category for grouping in the newsletter */
  category: S.Literal(
    "community",
    "event-announcement",
    "meta-analysis",
    "news",
    "rules-update",
    "set-reveal",
    "strategy",
    "tournament-results",
  ),
  /** Creator/channel name for attribution and filtering (e.g., "TrickyGym", "spragels Pocket") */
  creatorName: S.optional(S.String),
  /** Optional image URL for rich previews */
  imageUrl: S.optional(S.String),
  /** Publication or discovery date (ISO 8601) */
  publishedAt: S.String,
  /** Raw scraped HTML for downstream processing (not stored long-term) */
  rawHtml: S.optional(S.String),
  /** Where this item came from */
  source: S.Literal(
    "limitless",
    "pokebeach",
    "pokegym",
    "pokemoncard",
    "pokemon.com",
    "reddit",
    "rss",
    "tcgplayer",
    "twitter",
    "youtube",
  ),
  /** Override display label (e.g., "TrickyGym (YouTube)") */
  sourceLabel: S.optional(S.String),
  /** Short summary for the newsletter (1-3 sentences) */
  summary: S.String,
  /** Human-readable title */
  title: S.String,
  /** Canonical URL to link to */
  url: S.String,
});

export type NewsletterItem = S.Schema.Type<typeof NewsletterItemSchema>;

/**
 * Extended item with engagement data and source-native IDs.
 * Adapters produce this; it converts directly to BigQuery rows.
 */
export const EnrichedNewsletterItemSchema = S.Struct({
  ...NewsletterItemSchema.fields,
  /** Comments/reply count from source */
  comments: S.optional(S.Number),
  /** Engagement score from source (Reddit score, likes, etc.) */
  score: S.optional(S.Number),
  /** Native identifier from the source platform */
  sourceItemId: S.String,
  /** Content tags (flairs, labels, categories) */
  tags: S.optional(S.Array(S.String)),
  /** View count from source */
  views: S.optional(S.Number),
});

export type EnrichedNewsletterItem = S.Schema.Type<
  typeof EnrichedNewsletterItemSchema
>;
