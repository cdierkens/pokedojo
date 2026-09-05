/**
 * YouTube Data API v3 client — Effect service wrapping playlist, search, and video endpoints.
 */
import { Effect } from "effect";

// --- Errors ---

export interface PlaylistItem {
  readonly channelId: string;
  readonly channelTitle: string;
  readonly description: string;
  readonly publishedAt: string;
  readonly thumbnailUrl: string;
  readonly title: string;
  readonly videoId: string;
}

// --- Types ---

export interface PlaylistPage {
  readonly items: readonly PlaylistItem[];
  readonly nextPageToken: null | string;
  readonly totalResults: number;
}

export interface SearchPage {
  readonly items: readonly SearchResult[];
  readonly nextPageToken: null | string;
  readonly totalResults: number;
}

export interface SearchResult {
  readonly channelId: string;
  readonly channelTitle: string;
  readonly description: string;
  readonly publishedAt: string;
  readonly thumbnailUrl: string;
  readonly title: string;
  readonly videoId: string;
}

export interface VideoDetails {
  readonly channelId: string;
  readonly channelTitle: string;
  readonly commentCount: number;
  readonly description: string;
  readonly durationIso: string;
  readonly likeCount: number;
  readonly publishedAt: string;
  readonly tags: readonly string[];
  readonly thumbnailUrl: string;
  readonly title: string;
  readonly videoId: string;
  readonly viewCount: number;
}

export interface YouTubeApiClient {
  readonly getChannelUploadsPlaylistByHandle: (
    handle: string,
  ) => Effect.Effect<string, YouTubeApiError>;

  readonly getPlaylistItems: (
    playlistId: string,
    pageToken?: string,
  ) => Effect.Effect<PlaylistPage, YouTubeApiError>;

  readonly getVideoDetails: (
    videoIds: readonly string[],
  ) => Effect.Effect<readonly VideoDetails[], YouTubeApiError>;

  readonly searchVideos: (
    query: string,
    options?: { maxResults?: number; publishedAfter?: string; },
  ) => Effect.Effect<SearchPage, YouTubeApiError>;
}

// --- Service interface ---

export class YouTubeApiError {
  readonly _tag = "YouTubeApiError";
  constructor(
    readonly message: string,
    readonly statusCode?: number,
    readonly cause?: unknown,
  ) {}
}

// --- Helpers for safe property access without assertions ---

function arr(obj: unknown, ...path: string[]): unknown[] {
  let current: unknown = obj;
  for (const key of path) {
    if (current == null || typeof current !== "object") return [];
    current = (current as never)[key]; // eslint-disable-line @typescript-eslint/consistent-type-assertions -- indexing unknown object safely
  }
  return Array.isArray(current) ? current : [];
}

function num(obj: unknown, ...path: string[]): number {
  let current: unknown = obj;
  for (const key of path) {
    if (current == null || typeof current !== "object") return 0;
    current = (current as never)[key]; // eslint-disable-line @typescript-eslint/consistent-type-assertions -- indexing unknown object safely
  }
  return Number(current ?? 0);
}

function prop(obj: unknown, ...path: string[]): unknown {
  let current: unknown = obj;
  for (const key of path) {
    if (current == null || typeof current !== "object") return undefined;
    current = (current as never)[key]; // eslint-disable-line @typescript-eslint/consistent-type-assertions -- indexing unknown object safely
  }
  return current;
}

function str(obj: unknown, ...path: string[]): string {
  let current: unknown = obj;
  for (const key of path) {
    if (current == null || typeof current !== "object") return "";
    current = (current as never)[key]; // eslint-disable-line @typescript-eslint/consistent-type-assertions -- indexing unknown object safely
  }
  return typeof current === "string" ? current : String(current ?? "");
}

// --- Factory ---

const API_BASE = "https://www.googleapis.com/youtube/v3";

export function makeYouTubeApiClient(apiKey: string): YouTubeApiClient {
  const request = (
    endpoint: string,
    params: Record<string, string>,
  ): Effect.Effect<unknown, YouTubeApiError> =>
    Effect.tryPromise({
      catch: (cause) =>
        new YouTubeApiError(
          `YouTube API request failed: ${cause instanceof Error ? cause.message : String(cause)}`,
          undefined,
          cause,
        ),
      try: async () => {
        const url = new URL(`${API_BASE}/${endpoint}`);
        url.searchParams.set("key", apiKey);
        for (const [k, v] of Object.entries(params)) {
          url.searchParams.set(k, v);
        }
        const res = await fetch(url.toString());
        if (!res.ok) {
          const body = await res.text().catch(() => "");
          return Promise.reject(
            new YouTubeApiError(
              `YouTube API returned ${res.status}: ${body.slice(0, 200)}`,
              res.status,
            ),
          );
        }
        return res.json();
      },
    });

  return {
    getChannelUploadsPlaylistByHandle: (handle) =>
      Effect.gen(function* () {
        const data = yield* request("channels", {
          forHandle: handle,
          part: "contentDetails",
        });
        const first = arr(data, "items")[0];
        const uploads = str(prop(first, "contentDetails", "relatedPlaylists"), "uploads");
        if (!uploads) {
          return yield* Effect.fail(
            new YouTubeApiError(`No uploads playlist found for channel ${handle}`),
          );
        }
        return uploads;
      }),

    getPlaylistItems: (playlistId, pageToken) => {
      const params: Record<string, string> = {
        maxResults: "50",
        part: "snippet",
        playlistId,
      };
      if (pageToken) params.pageToken = pageToken;

      return Effect.map(request("playlistItems", params), (data) => {
        const items = arr(data, "items");
        return {
          items: items.map((item) => {
            const snippet = prop(item, "snippet");
            return {
              channelId: str(snippet, "channelId"),
              channelTitle: str(snippet, "channelTitle"),
              description: str(snippet, "description"),
              publishedAt: str(snippet, "publishedAt"),
              thumbnailUrl: str(prop(snippet, "thumbnails"), "medium", "url") || str(prop(snippet, "thumbnails"), "default", "url"),
              title: str(snippet, "title"),
              videoId: str(prop(snippet, "resourceId"), "videoId"),
            };
          }),
          nextPageToken: typeof prop(data, "nextPageToken") === "string" ? str(data, "nextPageToken") : null,
          totalResults: num(prop(data, "pageInfo"), "totalResults"),
        };
      });
    },

    getVideoDetails: (videoIds) => {
      if (videoIds.length === 0) return Effect.succeed([]);

      const params: Record<string, string> = {
        id: videoIds.join(","),
        part: "snippet,contentDetails,statistics",
      };

      return Effect.map(request("videos", params), (data) => {
        const items = arr(data, "items");
        return items.map((item) => {
          const snippet = prop(item, "snippet");
          const stats = prop(item, "statistics");
          const content = prop(item, "contentDetails");
          const tags = arr(snippet, "tags");
          return {
            channelId: str(snippet, "channelId"),
            channelTitle: str(snippet, "channelTitle"),
            commentCount: num(stats, "commentCount"),
            description: str(snippet, "description"),
            durationIso: str(content, "duration"),
            likeCount: num(stats, "likeCount"),
            publishedAt: str(snippet, "publishedAt"),
            tags: tags.map((t) => String(t)),
            thumbnailUrl: str(prop(snippet, "thumbnails"), "medium", "url") || str(prop(snippet, "thumbnails"), "default", "url"),
            title: str(snippet, "title"),
            videoId: str(item, "id"),
            viewCount: num(stats, "viewCount"),
          };
        });
      });
    },

    searchVideos: (query, options) => {
      const params: Record<string, string> = {
        maxResults: String(options?.maxResults ?? 25),
        order: "relevance",
        part: "snippet",
        q: query,
        type: "video",
      };
      if (options?.publishedAfter) params.publishedAfter = options.publishedAfter;

      return Effect.map(request("search", params), (data) => {
        const items = arr(data, "items");
        return {
          items: items.map((item) => {
            const snippet = prop(item, "snippet");
            return {
              channelId: str(snippet, "channelId"),
              channelTitle: str(snippet, "channelTitle"),
              description: str(snippet, "description"),
              publishedAt: str(snippet, "publishedAt"),
              thumbnailUrl: str(prop(snippet, "thumbnails"), "medium", "url") || str(prop(snippet, "thumbnails"), "default", "url"),
              title: str(snippet, "title"),
              videoId: str(prop(item, "id"), "videoId"),
            };
          }),
          nextPageToken: typeof prop(data, "nextPageToken") === "string" ? str(data, "nextPageToken") : null,
          totalResults: num(prop(data, "pageInfo"), "totalResults"),
        };
      });
    },
  };
}
