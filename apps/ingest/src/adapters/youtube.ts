/**
 * @deprecated Use `src/sources/youtube-community-source.ts` instead.
 * This adapter remains for the legacy newsletter pipeline until it is migrated.
 *
 * YouTube adapter — discovers competitive Pokémon TCG videos via search.
 * Uses YouTube Data API v3 with Google Cloud ADC (Application Default Credentials).
 * Searches for recent competitive content, filtering by relevance and view count.
 *
 * Auth:
 *   - Locally: `gcloud auth application-default login`
 *   - Cloud Run: automatic via service account
 *
 * Requires: YouTube Data API enabled in the GCP project.
 * Quota cost: ~100 units per search (free tier is 10,000 units/day).
 */
import { Duration, Effect, Schema } from "effect";
import { GoogleAuth } from "google-auth-library";

import type { EnrichedNewsletterItem, NewsletterItem } from "./newsletter-item.js";

// --- Errors ---

export class YouTubeAuthError extends Schema.TaggedError<YouTubeAuthError>()(
  "YouTubeAuthError",
  { message: Schema.String },
) {}

export class YouTubeFetchError extends Schema.TaggedError<YouTubeFetchError>()(
  "YouTubeFetchError",
  { message: Schema.String, statusCode: Schema.Number },
) {}

export class YouTubeParseError extends Schema.TaggedError<YouTubeParseError>()(
  "YouTubeParseError",
  { message: Schema.String },
) {}

// --- Constants ---

const YOUTUBE_API_BASE = "https://www.googleapis.com/youtube/v3";
const SCOPES = ["https://www.googleapis.com/auth/youtube.readonly"];

/** Search queries that surface competitive PTCG content */
const SEARCH_QUERIES = [
  "pokemon tcg competitive deck",
  "pokemon tcg tournament results",
];

const MAX_RESULTS_PER_QUERY = 10;

// --- YouTube API Response Schema ---

const YouTubeSnippetSchema = Schema.Struct({
  channelTitle: Schema.String,
  description: Schema.String,
  publishedAt: Schema.String,
  title: Schema.String,
});

const YouTubeSearchItemSchema = Schema.Struct({
  id: Schema.Struct({
    videoId: Schema.String,
  }),
  snippet: YouTubeSnippetSchema,
});

const YouTubeSearchResponseSchema = Schema.Struct({
  items: Schema.Array(YouTubeSearchItemSchema),
});

// --- Public API ---

/**
 * Search YouTube for recent competitive Pokémon TCG videos.
 * Returns videos from the past 7 days across multiple search queries.
 */
export const scrapeYouTubeVideos = (options?: {
  daysBack?: number;
  maxResults?: number;
}): Effect.Effect<
  EnrichedNewsletterItem[],
  YouTubeAuthError | YouTubeFetchError | YouTubeParseError
> => {
  const daysBack = options?.daysBack ?? 7;
  const maxResults = options?.maxResults ?? 15;

  return Effect.gen(function* () {
    const token = yield* getAccessToken();
    const publishedAfter = new Date(
      Date.now() - daysBack * 24 * 60 * 60 * 1000,
    ).toISOString();

    const results = yield* Effect.all(
      SEARCH_QUERIES.map((query) =>
        searchVideos({ maxResults: MAX_RESULTS_PER_QUERY, publishedAfter, query, token }),
      ),
      { concurrency: 2 },
    );

    // Deduplicate by videoId across queries
    const seen = new Set<string>();
    const items: EnrichedNewsletterItem[] = [];
    for (const batch of results) {
      for (const item of batch) {
        const videoId = item.url.split("v=")[1];
        if (videoId && !seen.has(videoId)) {
          seen.add(videoId);
          items.push(item);
        }
      }
    }

    return items.slice(0, maxResults);
  }).pipe(
    Effect.timeoutFail({
      duration: Duration.seconds(20),
      onTimeout: () =>
        new YouTubeFetchError({
          message: "YouTube search timed out after 20s",
          statusCode: 0,
        }),
    }),
  );
};

// --- Internal ---

const getAccessToken = (): Effect.Effect<
  string,
  YouTubeAuthError
> =>
  Effect.tryPromise({
    catch: (e) =>
      new YouTubeAuthError({
        message: `Failed to get Google auth token: ${String(e)}`,
      }),
    try: async () => {
      // Prefer explicit API key (simpler for local dev / CI)
      const apiKey = process.env.YOUTUBE_API_KEY;
      if (apiKey) return `__api_key__:${apiKey}`;

      const auth = new GoogleAuth({ scopes: SCOPES });
      const client = await auth.getClient();
      const tokenResponse = await client.getAccessToken();
      const token = typeof tokenResponse === "string"
        ? tokenResponse
        : tokenResponse?.token;
      if (!token) {
        return Promise.reject(new Error("No access token returned"));
      }
      return token;
    },
  });

const searchVideos = (params: {
  maxResults: number;
  publishedAfter: string;
  query: string;
  token: string;
}): Effect.Effect<
  EnrichedNewsletterItem[],
  YouTubeFetchError | YouTubeParseError
> => {
  const searchParams = new URLSearchParams({
    maxResults: String(params.maxResults),
    order: "relevance",
    part: "snippet",
    publishedAfter: params.publishedAfter,
    q: params.query,
    relevanceLanguage: "en",
    type: "video",
    videoDuration: "medium",
  });

  const url = `${YOUTUBE_API_BASE}/search?${searchParams.toString()}`;

  return Effect.tryPromise({
    catch: (e) => {
      const status =
        e instanceof Error && e.message.startsWith("HTTP ")
          ? Number(e.message.slice(5))
          : 0;
      return new YouTubeFetchError({
        message: `YouTube API request failed: ${String(e)}`,
        statusCode: status,
      });
    },
    try: async () => {
      // API key mode vs OAuth token mode
      const isApiKey = params.token.startsWith("__api_key__:");
      const finalUrl = isApiKey
        ? `${url}&key=${params.token.slice("__api_key__:".length)}`
        : url;
      const headers: Record<string, string> = isApiKey
        ? {}
        : { Authorization: `Bearer ${params.token}` };

      const r = await fetch(finalUrl, { headers });
      if (!r.ok) {
        return Promise.reject(new Error(`HTTP ${r.status}`));
      }
      return r.text();
    },
  }).pipe(
    Effect.flatMap((text) =>
      Effect.try({
        catch: (e) =>
          new YouTubeParseError({
            message: `Invalid JSON from YouTube API: ${String(e)}`,
          }),
        try: () => JSON.parse(text),
      }),
    ),
    Effect.flatMap((raw) =>
      Schema.decodeUnknown(YouTubeSearchResponseSchema)(raw).pipe(
        Effect.mapError(
          (e) =>
            new YouTubeParseError({
              message: `Failed to parse YouTube response: ${e.message}`,
            }),
        ),
      ),
    ),
    Effect.map((response) =>
      response.items.map((item) => toNewsletterItem(item)),
    ),
  );
};

type YouTubeSearchItem = Schema.Schema.Type<typeof YouTubeSearchItemSchema>;

function inferCategory(item: YouTubeSearchItem): NewsletterItem["category"] {
  const title = item.snippet.title.toLowerCase();
  const description = item.snippet.description.toLowerCase();

  if (title.includes("tournament") || title.includes("regional") || title.includes("internationals")) {
    return "tournament-results";
  }
  if (title.includes("deck") || title.includes("deck list") || title.includes("guide")) {
    return "strategy";
  }
  if (title.includes("meta") || title.includes("tier list")) {
    return "meta-analysis";
  }
  if (title.includes("reveal") || title.includes("new card") || title.includes("preview")) {
    return "set-reveal";
  }
  if (title.includes("rule") || title.includes("ban") || description.includes("banned")) {
    return "rules-update";
  }

  return "community";
}

function toNewsletterItem(item: YouTubeSearchItem): EnrichedNewsletterItem {
  const publishedAt = item.snippet.publishedAt.slice(0, 10);

  const summary = item.snippet.description
    ? item.snippet.description.slice(0, 300).replace(/\n+/g, " ").trim()
    : item.snippet.title;

  return {
    category: inferCategory(item),
    creatorName: item.snippet.channelTitle,
    publishedAt,
    source: "youtube",
    sourceItemId: item.id.videoId,
    sourceLabel: `${item.snippet.channelTitle} (YouTube)`,
    summary: summary || item.snippet.title,
    title: `${item.snippet.title} — ${item.snippet.channelTitle}`,
    url: `https://youtube.com/watch?v=${item.id.videoId}`,
  };
}

const writeStdout = (line = ""): void => {
  process.stdout.write(`${line}\n`);
};

// --- CLI entrypoint ---
if (import.meta.url === `file://${process.argv[1]}`) {
  Effect.runPromise(scrapeYouTubeVideos()).then((items) => {
    writeStdout(`\n🎬 YouTube — ${items.length} competitive PTCG videos (past week):\n`);
    for (const item of items) {
      writeStdout(`  [${item.category}] ${item.title.slice(0, 70)}`);
      writeStdout(`    ${item.url}\n`);
    }
  }).catch((e) => {
    process.stderr.write(`Failed: ${String(e)}\n`);
    process.exit(1);
  });
}
