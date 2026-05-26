/**
 * Reddit r/pkmntcg adapter — fetches top competitive posts via JSON API.
 *
 * Uses old.reddit.com JSON endpoints (no auth required, no browser needed).
 * Filters for high-signal posts by score threshold and flair relevance.
 *
 * Rate limit: Reddit asks for ≤60 requests/minute for unauthenticated access.
 * We make exactly one request per invocation.
 */
import { Duration, Effect, Schema } from "effect";

import type { EnrichedNewsletterItem, NewsletterItem } from "./newsletter-item.js";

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
const USER_AGENT = "PokeDojo/1.0 (newsletter aggregator; github.com/cdierkens/pokedojo)";

/** Minimum score for a post to be included */
const MIN_SCORE = 10;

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

const RedditPostSchema = Schema.Struct({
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
        data: RedditPostSchema,
      }),
    ),
  }),
});

// --- Public API ---

/**
 * Fetch top recent posts from r/pkmntcg.
 * Returns posts sorted by relevance (score × engagement).
 */
export const scrapeRedditPosts = (options?: {
  maxResults?: number;
  minScore?: number;
  sort?: "hot" | "new" | "top";
  timeframe?: "day" | "month" | "week" | "year";
}): Effect.Effect<EnrichedNewsletterItem[], RedditFetchError | RedditParseError> => {
  const maxResults = options?.maxResults ?? 15;
  const minScore = options?.minScore ?? MIN_SCORE;
  const sort = options?.sort ?? "top";
  const timeframe = options?.timeframe ?? "week";
  const params = sort === "top" ? `?t=${timeframe}&limit=50` : "?limit=50";
  const url = `${BASE_URL}/${sort}.json${params}`;

  return Effect.tryPromise({
    catch: (e) => {
      const status = e instanceof Error && e.message.startsWith("HTTP ")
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
  }).pipe(
    Effect.flatMap((text) =>
      Effect.try({
        catch: (e) =>
          new RedditParseError({
            message: `Invalid JSON from Reddit: ${String(e)}`,
          }),
        try: () => JSON.parse(text),
      }),
    ),
    Effect.flatMap((raw) =>
      Schema.decodeUnknown(RedditListingSchema)(raw).pipe(
        Effect.mapError(
          (e) =>
            new RedditParseError({
              message: `Failed to parse Reddit listing: ${e.message}`,
            }),
        ),
      ),
    ),
    Effect.map((listing) => {
      const posts = listing.data.children
        .map((child) => child.data)
        .filter((post) => !post.stickied)
        .filter(
          (post) =>
            post.score >= minScore ||
            (post.link_flair_text !== null &&
              HIGH_SIGNAL_FLAIRS.has(post.link_flair_text)),
        );

      return posts.slice(0, maxResults).map((post) => toNewsletterItem(post));
    }),
    Effect.timeoutFail({
      duration: Duration.seconds(15),
      onTimeout: () =>
        new RedditFetchError({
          message: `Request to r/${SUBREDDIT} timed out after 15s`,
          statusCode: 0,
        }),
    }),
  );
};

// --- Internal ---

type RedditPost = Schema.Schema.Type<typeof RedditPostSchema>;

function inferCategory(post: RedditPost): NewsletterItem["category"] {
  const flair = post.link_flair_text?.toLowerCase() ?? "";
  const title = post.title.toLowerCase();

  // Flair-based (highest confidence) — check explicit flairs first
  if (flair.includes("tournament")) return "tournament-results";
  if (flair.includes("meta")) return "meta-analysis";
  if (flair.includes("news") || flair.includes("announcement")) return "news";
  if (flair.includes("deck") || flair.includes("strategy")) return "strategy";

  // Title-based fallbacks (lower confidence)
  if (title.includes("tournament report")) return "tournament-results";
  if (title.includes("meta")) return "meta-analysis";
  if (title.includes("deck list")) return "strategy";
  if (/\brule\b|\bban\b|\bregulation\b/.test(title)) return "rules-update";
  if (title.includes("reveal") || title.includes("new card")) return "set-reveal";

  return "community";
}

const EMPTY_SELFTEXT = new Set(["", "[deleted]", "[removed]"]);

function toNewsletterItem(post: RedditPost): EnrichedNewsletterItem {
  const publishedAt = new Date(post.created_utc * 1000)
    .toISOString()
    .slice(0, 10);

  const trimmed = post.selftext.trim();
  const summary = !EMPTY_SELFTEXT.has(trimmed) && trimmed.length > 0
    ? trimmed.slice(0, 300).replace(/\n+/g, " ").trim()
    : post.title;

  const tags: string[] = [];
  if (post.link_flair_text) tags.push(post.link_flair_text);

  return {
    category: inferCategory(post),
    comments: post.num_comments,
    publishedAt,
    score: post.score,
    source: "reddit",
    sourceItemId: post.id,
    summary: summary || post.title,
    tags,
    title: post.title,
    url: `https://reddit.com${post.permalink}`,
  };
}

const writeStdout = (line = ""): void => {
  process.stdout.write(`${line}\n`);
};

// --- CLI entrypoint ---
if (import.meta.url === `file://${process.argv[1]}`) {
  Effect.runPromise(scrapeRedditPosts()).then((items) => {
    writeStdout(`\n🔴 Reddit r/${SUBREDDIT} — ${items.length} items (top/week):\n`);
    for (const item of items) {
      writeStdout(`  [${item.category}] ${item.title.slice(0, 70)}`);
      writeStdout(`    ${item.url}\n`);
    }
  });
}
