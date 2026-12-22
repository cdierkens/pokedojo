/**
 * Type definitions for the AI summarization pipeline.
 *
 * Three-pass architecture:
 *   1. Cluster — group raw items into story topics
 *   2. Rank — score and select top 5-7 stories
 *   3. Write — generate editorial blurbs
 */
import * as S from "effect/Schema";

// ---------------------------------------------------------------------------
// Pass 1: Clustering
// ---------------------------------------------------------------------------

/** Engagement signals computed from raw items before sending to LLM */
export const ClusterSignalsSchema = S.Struct({
  /** Highest Reddit score among items in this cluster */
  maxRedditScore: S.optional(S.Number),
  /** Highest YouTube view count among items */
  maxYouTubeViews: S.optional(S.Number),
  /** Hours since the most recent item in the cluster; omitted when dates are unknown */
  recencyHours: S.optional(S.Number),
  /** How many different sources cover this story */
  sourceCount: S.Number,
});

export type ClusterSignals = S.Schema.Type<typeof ClusterSignalsSchema>;

/** A group of items that cover the same event or topic */
export const StoryClusterSchema = S.Struct({
  /** Category for newsletter sectioning */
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
  /** Unique cluster identifier (slug) */
  id: S.String,
  /** Indices into the original items array */
  itemIndices: S.Array(S.Number),
  /** Engagement signals for ranking */
  signals: ClusterSignalsSchema,
  /** Human-readable topic name */
  topic: S.String,
});

export type StoryCluster = S.Schema.Type<typeof StoryClusterSchema>;

/** Pass 1 output — the LLM returns this shape (minus signals, which we compute) */
export const ClusterResponseSchema = S.Struct({
  clusters: S.Array(
    S.Struct({
      category: S.String,
      id: S.String,
      itemIndices: S.Array(S.Number),
      rejected: S.optional(S.Boolean),
      topic: S.String,
    }),
  ),
});

export type ClusterResponse = S.Schema.Type<typeof ClusterResponseSchema>;

// ---------------------------------------------------------------------------
// Pass 2: Ranking
// ---------------------------------------------------------------------------

/** A cluster selected for the newsletter with its rank and rationale */
export const RankedStorySchema = S.Struct({
  /** Cluster ID (references StoryCluster.id) */
  clusterId: S.String,
  /** Position in the newsletter (1 = top story) */
  rank: S.Number,
  /** Brief reason for inclusion (for debugging/editor review) */
  reason: S.String,
});

export type RankedStory = S.Schema.Type<typeof RankedStorySchema>;

/** Pass 2 output from LLM */
export const RankResponseSchema = S.Struct({
  selected: S.Array(RankedStorySchema),
});

export type RankResponse = S.Schema.Type<typeof RankResponseSchema>;

// ---------------------------------------------------------------------------
// Pass 3: Writing
// ---------------------------------------------------------------------------

/** A source link within an editorial story */
export const StorySourceSchema = S.Struct({
  /** Display label (e.g., "PokéBeach", "r/pkmntcg", "YouTube") */
  label: S.String,
  /** Original item title */
  title: S.String,
  /** Link URL */
  url: S.String,
});

export type StorySource = S.Schema.Type<typeof StorySourceSchema>;

/** Editor-picked anchor link for a story (max 3 per story) */
export const StoryHighlightSchema = S.Struct({
  /** Non-rendered chain-of-thought debug field */
  reason: S.String,
  /** Must match a URL in the story's sources array */
  url: S.String,
});

export type StoryHighlight = S.Schema.Type<typeof StoryHighlightSchema>;

/** A single editorial story in the newsletter */
export const EditorialStorySchema = S.Struct({
  /** 2-3 sentence editorial blurb */
  blurb: S.String,
  /** Punchy 5-10 word headline */
  headline: S.String,
  /** Editor-picked anchor links (0..3). Absent = aggregate story. */
  highlights: S.optional(S.Array(StoryHighlightSchema)),
  /** Optional image URL (best from the cluster) */
  imageUrl: S.optional(S.NullOr(S.String)),
  /** Source links */
  sources: S.Array(StorySourceSchema),
});

export type EditorialStory = S.Schema.Type<typeof EditorialStorySchema>;

/** A section of the newsletter (maps to a category) */
export const NewsletterSectionSchema = S.Struct({
  /** Section category key */
  category: S.String,
  /** Section emoji */
  emoji: S.String,
  /** Stories in this section */
  stories: S.Array(EditorialStorySchema),
});

export type NewsletterSection = S.Schema.Type<typeof NewsletterSectionSchema>;

/** The complete newsletter edition — final output of the pipeline */
export const NewsletterEditionSchema = S.Struct({
  /** Generation timestamp (ISO 8601) */
  generatedAt: S.String,
  /** Edition date ID (e.g., "2026-05-24") */
  id: S.String,
  /** 1-2 sentence newsletter intro */
  intro: S.String,
  /** Ordered sections */
  sections: S.Array(NewsletterSectionSchema),
});

export type NewsletterEdition = S.Schema.Type<typeof NewsletterEditionSchema>;

/** Pass 3 output matches NewsletterEdition (reuse the schema) */
export const WriteResponseSchema = NewsletterEditionSchema;

// ---------------------------------------------------------------------------
// Gemini raw response (sources ranked by LLM relevance)
// ---------------------------------------------------------------------------

/** A source ranked by the LLM as most relevant to a story */
export const GeminiRankedSourceSchema = S.Struct({
  /** Brief reason this source was selected */
  reason: S.String,
  /** URL that must match a real item in the cluster */
  url: S.String,
});

export type GeminiRankedSource = S.Schema.Type<typeof GeminiRankedSourceSchema>;

/** Raw story from Gemini — headline + blurb + optional highlights */
export const GeminiWriteStorySchema = S.Struct({
  /** 2-3 sentence editorial blurb */
  blurb: S.String,
  /** Cluster ID this story was generated from */
  clusterId: S.optional(S.String),
  /** Punchy 5-10 word headline */
  headline: S.String,
  /** Writer-chosen anchor URLs (0..3) — must match real cluster item URLs */
  highlights: S.optional(S.Array(GeminiRankedSourceSchema)),
  /** Optional image URL (best from the cluster) */
  imageUrl: S.optional(S.NullOr(S.String)),
  /** DEPRECATED: no longer produced by Pass 3a. Kept for backward compat with old responses. */
  topSources: S.optional(S.Array(GeminiRankedSourceSchema)),
});

export type GeminiWriteStory = S.Schema.Type<typeof GeminiWriteStorySchema>;

/** Raw section from Gemini */
export const GeminiWriteSectionSchema = S.Struct({
  category: S.String,
  emoji: S.String,
  stories: S.Array(GeminiWriteStorySchema),
});

/** Raw Gemini write pass response — no sources in stories */
export const GeminiWriteResponseSchema = S.Struct({
  intro: S.String,
  sections: S.Array(GeminiWriteSectionSchema),
});

// ---------------------------------------------------------------------------
// Section metadata
// ---------------------------------------------------------------------------

/** Maps categories to their display emoji and heading */
export const SECTION_META: Record<string, { emoji: string; heading: string }> = {
  "community": { emoji: "💬", heading: "Community Picks" },
  "event-announcement": { emoji: "📅", heading: "Upcoming Events" },
  "meta-analysis": { emoji: "📊", heading: "Meta Watch" },
  "news": { emoji: "📰", heading: "News & Announcements" },
  "rules-update": { emoji: "📋", heading: "Rules & Bans" },
  "set-reveal": { emoji: "✨", heading: "New Cards" },
  "strategy": { emoji: "🎯", heading: "Strategy & Decks" },
  "tournament-results": { emoji: "🏆", heading: "Tournament Results" },
};
