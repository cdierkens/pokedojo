/**
 * youtube-community source — Discovers trending competitive Pokémon TCG content
 * from the broader creator community via keyword search.
 *
 * Destination: BQ (source='youtube', category='video'|'strategy'|etc, content_type='vod_transcript')
 * Scheduler:   pokedojo-youtube-community-daily (ENABLED)
 * Discovery:   Searches YouTube for recent TCG content + refreshes last 7 days.
 * Work:        Fetches transcript + video details, upserts to BQ via MERGE.
 */
import type {
  DiscoverContext,
  Source,
  WatermarkContext,
  WorkContext,
  WorkResult,
} from "@pokedojo/ingest-framework/src/source.js";
import type { WorkUnit } from "@pokedojo/ingest-framework/src/types.js";

import { DiscoverError, WorkError } from "@pokedojo/ingest-framework";
import { Effect } from "effect";

import type { BigQueryIngest } from "../bigquery/ingest.js";
import type { RawItemRow } from "../bigquery/schema.js";
import type { TranscriptEntry, TranscriptService, YouTubeApiClient } from "../youtube/index.js";

import { MERGE_KEYS } from "../bigquery/ingest.js";
import { stableContentHash } from "../bigquery/schema.js";
import { isOnTopic } from "../content-filter.js";
import { flattenTranscript } from "../youtube/index.js";

// --- Watermark ---

export interface YouTubeCommunityConfig {
  /** Search queries to discover content */
  readonly queries: readonly string[];
  /** How many days back to refresh engagement stats (default: 7) */
  readonly refreshWindowDays?: number;
}

// --- Config ---

interface CommunityWatermark {
  /** Video IDs with their discovery timestamp (for 7-day refresh window) */
  readonly discoveredVideos: readonly { readonly discoveredAt: string; readonly videoId: string }[];
  readonly syncedAt: string;
}

// --- Constants ---

const DEFAULT_REFRESH_DAYS = 7;
const MAX_SEARCH_RESULTS = 25;

// --- Module-level state ---

let lastDiscoveredIds: string[] = [];

// --- Helpers ---

/** Parse ISO 8601 duration to seconds */
function parseDuration(iso: string): number {
  const match = /PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/.exec(iso);
  if (!match) return 0;
  const hours = parseInt(match[1] ?? "0", 10);
  const minutes = parseInt(match[2] ?? "0", 10);
  const seconds = parseInt(match[3] ?? "0", 10);
  return hours * 3600 + minutes * 60 + seconds;
}

/** Slugify a string for tags */
function slugify(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

// --- Factory ---

export const makeYouTubeCommunitySource = (deps: {
  bqIngest: BigQueryIngest;
  config: YouTubeCommunityConfig;
  transcript: TranscriptService;
  youtube: YouTubeApiClient;
}): Source => ({
  computeWatermark: (ctx: WatermarkContext) => {
    const prevWatermark = ctx.run.watermark as CommunityWatermark | undefined; // eslint-disable-line @typescript-eslint/consistent-type-assertions -- opaque watermark
    const discoveredIds = Array.isArray(ctx.run.metadata?.discoveredIds)
      ? (ctx.run.metadata.discoveredIds as string[]) // eslint-disable-line @typescript-eslint/consistent-type-assertions -- array from getDiscoveryMetadata
      : [];

    const now = new Date().toISOString();
    const newEntries = discoveredIds.map((videoId) => ({ discoveredAt: now, videoId }));

    // Keep entries from previous + new, pruning anything older than refresh window
    const refreshDays = deps.config.refreshWindowDays ?? DEFAULT_REFRESH_DAYS;
    const cutoff = new Date(Date.now() - refreshDays * 24 * 60 * 60 * 1000).toISOString();
    const combined = [
      ...(prevWatermark?.discoveredVideos ?? []).filter((v) => v.discoveredAt >= cutoff),
      ...newEntries,
    ];

    // Deduplicate by videoId (keep most recent)
    const byId = new Map<string, { discoveredAt: string; videoId: string }>();
    for (const entry of combined) {
      const existing = byId.get(entry.videoId);
      if (!existing || entry.discoveredAt > existing.discoveredAt) {
        byId.set(entry.videoId, entry);
      }
    }

    return Effect.succeed({
      discoveredVideos: [...byId.values()],
      syncedAt: now,
    });
  },

  discover: (ctx: DiscoverContext<unknown>) =>
    Effect.gen(function* () {
      const watermark = ctx.lastRun?.watermark as CommunityWatermark | undefined; // eslint-disable-line @typescript-eslint/consistent-type-assertions -- opaque watermark

      const seenIds = new Set<string>();
      const allUnits: WorkUnit[] = [];

      // 1. Search for new videos
      const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();

      for (const query of deps.config.queries) {
        const page = yield* Effect.mapError(
          deps.youtube.searchVideos(query, {
            maxResults: MAX_SEARCH_RESULTS,
            publishedAfter: thirtyDaysAgo,
          }),
          (e) =>
            new DiscoverError({
              cause: e,
              message: `YouTube search failed for "${query}": ${e.message}`,
              source: "youtube-community",
            }),
        );

        for (const item of page.items) {
          if (seenIds.has(item.videoId)) continue;
          seenIds.add(item.videoId);

          allUnits.push({
            id: item.videoId,
            metadata: {
              channelId: item.channelId,
              channelTitle: item.channelTitle,
              isRefresh: false,
              publishedAt: item.publishedAt,
              title: item.title,
            },
          });
        }
      }

      // 2. Add refresh candidates (videos discovered in last N days)
      const refreshDays = deps.config.refreshWindowDays ?? DEFAULT_REFRESH_DAYS;
      const cutoff = new Date(Date.now() - refreshDays * 24 * 60 * 60 * 1000).toISOString();

      if (watermark?.discoveredVideos) {
        for (const entry of watermark.discoveredVideos) {
          if (entry.discoveredAt < cutoff) continue;
          if (seenIds.has(entry.videoId)) continue;
          seenIds.add(entry.videoId);

          allUnits.push({
            id: entry.videoId,
            metadata: { isRefresh: true },
          });
        }
      }

      lastDiscoveredIds = allUnits
        .filter((u) => {
          const m = u.metadata as Record<string, unknown> | undefined; // eslint-disable-line @typescript-eslint/consistent-type-assertions -- narrowed
          return m?.isRefresh !== true;
        })
        .map((u) => u.id);

      return allUnits;
    }),

  displayName: "YouTube",

  getDiscoveryMetadata: () => ({ discoveredIds: [...lastDiscoveredIds] }),
  name: "youtube-community",

  work: (unit: WorkUnit, ctx: WorkContext): Effect.Effect<WorkResult, WorkError> =>
    Effect.gen(function* () {
      const meta =
        unit.metadata != null && typeof unit.metadata === "object"
          ? (unit.metadata as Record<string, unknown>) // eslint-disable-line @typescript-eslint/consistent-type-assertions -- narrowed via typeof
          : {};

      const videoId = unit.id;
      const isRefresh = meta.isRefresh === true;

      // 1. Fetch video details (always — we need fresh stats)
      const details = yield* Effect.mapError(
        deps.youtube.getVideoDetails([videoId]),
        (e) => new WorkError(`Failed to get video details for ${videoId}: ${e.message}`, e),
      );
      const video = details[0];
      if (!video) {
        return yield* Effect.fail(new WorkError(`No video details returned for ${videoId}`));
      }

      // Topic filter — skip off-topic content
      const topicCheck = isOnTopic(video.title);
      if (!topicCheck.pass) {
        yield* Effect.logInfo(`Blocked off-topic video: "${video.title}" (reason: ${topicCheck.reason})`);
        return { rowsWritten: 0, skipped: "off-topic" };
      }

      // 2. Fetch transcript (skip for refresh-only — already have it)
      let transcriptEntries: null | readonly TranscriptEntry[] = null;
      if (!isRefresh) {
        transcriptEntries = yield* Effect.mapError(
          deps.transcript.getTranscript(videoId),
          (e) => new WorkError(`Transcript fetch failed for ${videoId}: ${e.message}`, e),
        );
      }

      // 3. Build metadata
      const now = new Date().toISOString();
      const durationSeconds = parseDuration(video.durationIso);

      const communityMetadata = {
        channel_id: video.channelId,
        channel_name: video.channelTitle,
        comment_count: video.commentCount,
        discovered_at: typeof meta.publishedAt === "string" ? now : now,
        duration_seconds: durationSeconds,
        last_refreshed_at: now,
        like_count: video.likeCount,
        thumbnail_url: video.thumbnailUrl,
        transcript_entries: transcriptEntries,
        transcript_text: transcriptEntries ? flattenTranscript(transcriptEntries) : null,
        video_id: videoId,
        view_count: video.viewCount,
      };

      const hash = stableContentHash(communityMetadata);

      const row: RawItemRow = {
        category: "video",
        content_hash: hash,
        content_type: "community_video",
        ingested_at: now,
        metadata: communityMetadata,
        published_at: video.publishedAt,
        row_id: `youtube:community:${videoId}`,
        run_id: ctx.runId,
        source: "youtube",
        source_item_id: videoId,
        tags: [slugify(video.channelTitle)],
        title: video.title,
      };

      // 4. Upsert via MERGE
      const result = yield* Effect.mapError(
        deps.bqIngest.mergeItems([row], MERGE_KEYS),
        (e) => new WorkError(`BQ merge failed for community video ${videoId}: ${String(e)}`, e),
      );

      return { rowsWritten: result.mergedCount };
    }),
});
