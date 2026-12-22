/**
 * youtube-community source — Discovers trending competitive Pokémon TCG content
 * from the broader creator community via keyword search.
 *
 * Destination: BQ (source='youtube', category='video'|'strategy'|etc, content_type='vod_transcript')
 * Scheduler:   pokedojo-youtube-community-daily (ENABLED)
 * Discovery:   Searches YouTube for recent TCG content + refreshes last 7 days.
 * Work:        Fetches transcript + video details, appends to BQ.
 */
import type {
  DiscoverContext,
  Source,
  WatermarkContext,
  WorkContext,
  WorkResult,
} from "@pokedojo/ingest-framework/src/source.js";
import type { WorkUnit } from "@pokedojo/ingest-framework/src/types.js";

import { dedupeUnits, DiscoverError, WorkError } from "@pokedojo/ingest-framework";
import { Effect } from "effect";

import type { BigQueryIngest } from "../bigquery/ingest.js";
import type { RawItemRow } from "../bigquery/schema.js";
import type { TranscriptService, YouTubeApiClient } from "../youtube/index.js";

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
/** Videos per work unit. One append covers the whole chunk. */
const VOD_BATCH_SIZE = 25;
/** Concurrent transcript fetches within one chunk. */
const TRANSCRIPT_FETCH_CONCURRENCY = 5;

interface ChunkVideo extends Record<string, unknown> {
  readonly isRefresh?: boolean;
  readonly videoId: string;
}

/** Read the chunk of videos carried by a work unit. */
function readChunk(unit: WorkUnit): readonly ChunkVideo[] {
  const raw = unit.metadata;
  const record: Record<string, unknown> = raw != null && typeof raw === "object" ? { ...raw } : {};
  const videos = Array.isArray(record.videos) ? record.videos : [];
  return videos.filter((v): v is ChunkVideo => {
    if (v == null || typeof v !== "object") return false;
    const r: Record<string, unknown> = { ...v };
    return typeof r.videoId === "string" && r.videoId !== "";
  });
}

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

function readCommunityWatermark(
  raw: Record<string, unknown> | undefined
): CommunityWatermark | undefined {
  if (raw == null) return undefined;
  const discoveredVideos = Array.isArray(raw.discoveredVideos)
    ? raw.discoveredVideos.flatMap((entry) => {
        if (entry == null || typeof entry !== "object") return [];
        const record: Record<string, unknown> = { ...entry };
        return typeof record.discoveredAt === "string" &&
          typeof record.videoId === "string"
          ? [{ discoveredAt: record.discoveredAt, videoId: record.videoId }]
          : [];
      })
    : [];
  const syncedAt = typeof raw.syncedAt === "string" ? raw.syncedAt : "";
  return { discoveredVideos, syncedAt };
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
    const prevWatermark = readCommunityWatermark(ctx.previousWatermark);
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
      const watermark = readCommunityWatermark(ctx.lastRun?.watermark);

      const seenIds = new Set<string>();
      const candidates: Record<string, unknown>[] = [];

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

          candidates.push({
            isRefresh: false,
            publishedAt: item.publishedAt,
            videoId: item.videoId,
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

          candidates.push({ isRefresh: true, videoId: entry.videoId });
        }
      }

      lastDiscoveredIds = candidates
        .filter((c) => c.isRefresh !== true)
        .map((c) => String(c.videoId));

      // One work unit per CHUNK of videos, not per video. Each unit writes its
      // whole chunk in a single batched append.
      const allUnits: WorkUnit[] = [];
      for (let i = 0; i < candidates.length; i += VOD_BATCH_SIZE) {
        allUnits.push({
          id: `batch-${String(i)}`,
          metadata: { videos: candidates.slice(i, i + VOD_BATCH_SIZE) },
        });
      }

      return dedupeUnits(allUnits);
    }),

  displayName: "YouTube",

  getDiscoveryMetadata: () => ({ discoveredIds: [...lastDiscoveredIds] }),
  name: "youtube-community",

  work: (unit: WorkUnit, ctx: WorkContext): Effect.Effect<WorkResult, WorkError> =>
    Effect.gen(function* () {
      const candidates = readChunk(unit);
      const videoIds = candidates.map((c) => c.videoId);

      // One batched API call for the whole chunk.
      const details = yield* Effect.mapError(
        deps.youtube.getVideoDetails(videoIds),
        (e) => new WorkError(`Failed to get video details for ${unit.id}: ${e.message}`, e),
      );
      const byId = new Map(details.map((video) => [video.videoId ?? "", video]));

      // Transcripts are the slow part (browser fetch), so fan out with a cap.
      // Refresh-only candidates already have a transcript and skip the fetch.
      const transcripts = yield* Effect.all(
        candidates.filter((c) => c.isRefresh !== true).map((c) =>
          deps.transcript.getTranscript(c.videoId).pipe(
            Effect.map((entries) => ({ entries, videoId: c.videoId })),
            Effect.mapError(
              (e) => new WorkError(`Transcript fetch failed for ${c.videoId}: ${e.message}`, e),
            ),
          ),
        ),
        { concurrency: TRANSCRIPT_FETCH_CONCURRENCY },
      );
      const transcriptById = new Map(transcripts.map((t) => [t.videoId, t.entries]));

      const now = new Date().toISOString();
      const rows: RawItemRow[] = [];

      for (const candidate of candidates) {
        const video = byId.get(candidate.videoId);
        if (!video) continue;

        // Topic filter — skip off-topic content
        const topicCheck = isOnTopic(video.title);
        if (!topicCheck.pass) {
          yield* Effect.logInfo(`Blocked off-topic video: "${video.title}" (reason: ${topicCheck.reason})`);
          continue;
        }

        const transcriptEntries = candidate.isRefresh === true ? null : transcriptById.get(candidate.videoId) ?? null;
        const communityMetadata = {
          channel_id: video.channelId,
          channel_name: video.channelTitle,
          comment_count: video.commentCount,
          discovered_at: now,
          duration_seconds: parseDuration(video.durationIso),
          last_refreshed_at: now,
          like_count: video.likeCount,
          thumbnail_url: video.thumbnailUrl,
          transcript_entries: transcriptEntries,
          transcript_text: transcriptEntries ? flattenTranscript(transcriptEntries) : null,
          video_id: candidate.videoId,
          view_count: video.viewCount,
        };

        rows.push({
          category: "video",
          content_hash: stableContentHash(communityMetadata),
          content_type: "community_video",
          ingested_at: now,
          metadata: communityMetadata,
          published_at: video.publishedAt,
          row_id: `youtube:community:${candidate.videoId}`,
          run_id: ctx.runId,
          source: "youtube",
          source_item_id: candidate.videoId,
          tags: [slugify(video.channelTitle)],
          title: video.title,
        });
      }

      if (rows.length === 0) {
        return { rowsWritten: 0 };
      }

      // One append for the whole chunk instead of one per video.
      const result = yield* Effect.mapError(
        deps.bqIngest.appendItems(rows),
        (e) => new WorkError(`BQ merge failed for community video batch ${unit.id}: ${String(e)}`, e),
      );

      return { rowsWritten: result.appendedCount };
    }),
});
