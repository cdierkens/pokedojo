/**
 * Reddit r/pkmntcg scraper — fetches top competitive posts via JSON API.
 *
 * Uses old.reddit.com JSON endpoints (no auth required, no browser needed).
 * Filters for high-signal posts by score threshold and flair relevance.
 * One request per invocation — well under Reddit's 60 req/min limit.
 */
import { Duration, Effect, Schema } from "effect";

import type { BrowserScraper } from "../browser-scrape.js";

// --- Errors ---

export class RedditFetchError extends Schema.TaggedError<RedditFetchError>()(
  "RedditFetchError",
  { message: Schema.String, statusCode: Schema.Number },
) {}

export class RedditParseError extends Schema.TaggedError<RedditParseError>()(
  "RedditParseError",
  { message: Schema.String },
) {}

// --- Constants ---

const SUBREDDIT = "pkmntcg";
const BASE_URL = `https://old.reddit.com/r/${SUBREDDIT}`;
const USER_AGENT = "PokeDojo/1.0 (ingest; github.com/cdierkens/pokedojo)";

/** Minimum score for a post to be included */
const DEFAULT_MIN_SCORE = 10;

/** Flairs that are always included regardless of score */
const HIGH_SIGNAL_FLAIRS = new Set([
  "Announcement",
  "Deck List",
  "Meta Discussion",
  "News",
  "Strategy",
  "Tournament Report",
]);

// --- Reddit JSON Schema ---

const RedditPostDataSchema = Schema.Struct({
  created_utc: Schema.Number,
  id: Schema.String,
  link_flair_text: Schema.NullOr(Schema.String),
  num_comments: Schema.Number,
  permalink: Schema.String,
  score: Schema.Number,
  selftext: Schema.String,
  stickied: Schema.Boolean,
  title: Schema.String,
  upvote_ratio: Schema.Number,
});

const RedditListingSchema = Schema.Struct({
  data: Schema.Struct({
    children: Schema.Array(
      Schema.Struct({
        data: RedditPostDataSchema,
      }),
    ),
  }),
});

// --- Public Types ---

export interface FetchOptions {
  readonly maxResults?: number;
  readonly minScore?: number;
  readonly timeRange?: "month" | "week";
}

export interface ParsedRedditPost extends RedditPost {
  readonly category: string;
  readonly publishedAt: string;
  readonly url: string;
}

// --- Public API ---

export interface RedditPost {
  readonly createdUtc: number;
  readonly flair: null | string;
  readonly id: string;
  readonly numComments: number;
  readonly permalink: string;
  readonly score: number;
  readonly selftext: string;
  readonly stickied: boolean;
  readonly title: string;
  readonly upvoteRatio: number;
}

const EMPTY_SELFTEXT = new Set(["", "[deleted]", "[removed]"]);

/**
 * Fetch top posts from r/pkmntcg (past week) using BrowserScraper, filter for quality, and return parsed posts.
 */
export const fetchRedditPosts = (
  options?: FetchOptions & { readonly browserScraper?: BrowserScraper },
): Effect.Effect<readonly ParsedRedditPost[], RedditFetchError | RedditParseError> => {
  const maxResults = options?.maxResults ?? 15;
  const minScore = options?.minScore ?? DEFAULT_MIN_SCORE;
  const timeRange = options?.timeRange ?? "week";
  const url = `${BASE_URL}/top.json?t=${timeRange}&limit=50`;

  const fetchEffect = options?.browserScraper
    ? // Use BrowserScraper (real Chrome) — immune to UA/IP blocking
      options.browserScraper.scrapeWithContext("reddit", url).pipe(
        Effect.map((result) => {
          // Browser renders JSON as text in <pre> or raw body
          const text = result.html.replace(/<[^>]*>/g, "").trim();
          return text;
        }),
        Effect.mapError(
          (e) =>
            new RedditFetchError({
              message: `Browser scrape failed for r/${SUBREDDIT}: ${String(e)}`,
              statusCode: 0,
            }),
        ),
      )
    : // Fallback to direct fetch (works locally, may fail on Cloud Run)
      Effect.tryPromise({
        catch: (e) => {
          const status =
            e instanceof Error && e.message.startsWith("HTTP ")
              ? Number(e.message.slice(5))
              : 0;
          return new RedditFetchError({
            message: `Failed to fetch r/${SUBREDDIT}: ${String(e)}`,
            statusCode: status,
          });
        },
        try: async () => {
          const r = await fetch(url, { headers: { "User-Agent": USER_AGENT } });
          if (!r.ok) {
            return Promise.reject(new Error(`HTTP ${r.status}`));
          }
          return r.text();
        },
      });

  return fetchEffect.pipe(
    Effect.flatMap((text) =>
      Effect.try({
        catch: (e) =>
          new RedditParseError({
            message: `Invalid JSON from Reddit: ${String(e)}`,
          }),
        try: () => JSON.parse(text),
      }),
    ),
    Effect.flatMap((raw) => parseRedditListing(raw)),
    Effect.map((posts) => filterPosts(posts, { maxResults, minScore })),
    Effect.map((posts) => posts.map(toParsedPost)),
    Effect.timeoutFail({
      duration: Duration.seconds(options?.browserScraper ? 45 : 15),
      onTimeout: () =>
        new RedditFetchError({
          message: `Request to r/${SUBREDDIT} timed out`,
          statusCode: 0,
        }),
    }),
  );
};

/**
 * Parse raw Reddit listing JSON into typed RedditPost array.
 */
export const parseRedditListing = (
  raw: unknown,
): Effect.Effect<readonly RedditPost[], RedditParseError> =>
  Schema.decodeUnknown(RedditListingSchema)(raw).pipe(
    Effect.map((listing) =>
      listing.data.children.map((child) => ({
        createdUtc: child.data.created_utc,
        flair: child.data.link_flair_text,
        id: child.data.id,
        numComments: child.data.num_comments,
        permalink: child.data.permalink,
        score: child.data.score,
        selftext: child.data.selftext,
        stickied: child.data.stickied,
        title: child.data.title,
        upvoteRatio: child.data.upvote_ratio,
      })),
    ),
    Effect.mapError(
      (e) =>
        new RedditParseError({
          message: `Failed to parse Reddit listing: ${e.message}`,
        }),
    ),
  );

/**
 * Filter posts by score threshold and flair relevance. Removes stickied posts.
 */
export function filterPosts(
  posts: readonly RedditPost[],
  opts?: { maxResults?: number; minScore?: number },
): readonly RedditPost[] {
  const minScore = opts?.minScore ?? DEFAULT_MIN_SCORE;
  const maxResults = opts?.maxResults ?? 15;

  return posts
    .filter((post) => !post.stickied)
    .filter(
      (post) =>
        post.score >= minScore ||
        (post.flair !== null && HIGH_SIGNAL_FLAIRS.has(post.flair)),
    )
    .slice(0, maxResults);
}

/**
 * Get the body content for a post. Returns selftext if present, otherwise title.
 */
export function getPostContent(post: RedditPost): string {
  const trimmed = post.selftext.trim();
  if (EMPTY_SELFTEXT.has(trimmed) || trimmed.length === 0) {
    return post.title;
  }
  return trimmed;
}

/**
 * Infer article category from flair and title.
 */
export function inferCategory(post: RedditPost): string {
  const flair = post.flair?.toLowerCase() ?? "";
  const title = post.title.toLowerCase();

  // Flair-based (highest confidence)
  if (flair.includes("tournament")) return "tournament-results";
  if (flair.includes("meta")) return "meta-analysis";
  if (flair.includes("news") || flair.includes("announcement")) return "news";
  if (flair.includes("deck") || flair.includes("strategy")) return "strategy";

  // Title-based fallbacks
  if (title.includes("tournament report")) return "tournament-results";
  if (title.includes("meta")) return "meta-analysis";
  if (title.includes("deck list")) return "strategy";
  if (/\brule\b|\bban\b|\bregulation\b/.test(title)) return "rules-update";
  if (title.includes("reveal") || title.includes("new card")) return "set-reveal";

  return "community";
}

// --- Internal ---

function toParsedPost(post: RedditPost): ParsedRedditPost {
  const publishedAt = new Date(post.createdUtc * 1000)
    .toISOString()
    .slice(0, 10);

  return {
    ...post,
    category: inferCategory(post),
    publishedAt,
    url: `https://reddit.com${post.permalink}`,
  };
}
