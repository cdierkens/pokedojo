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
    "pokemon.com",
    "reddit",
    "youtube",
  ),
  /** Short summary for the newsletter (1-3 sentences) */
  summary: S.String,
  /** Human-readable title */
  title: S.String,
  /** Canonical URL to link to */
  url: S.String,
});

export type NewsletterItem = S.Schema.Type<typeof NewsletterItemSchema>;
