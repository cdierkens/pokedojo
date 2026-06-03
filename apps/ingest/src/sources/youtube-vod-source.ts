/**
 * youtube-vods source — Discovers and ingests tournament match footage
 * from official Pokémon TCG channels (Play! Pokémon, Top Cut).
 *
 * Destination: BQ (source='youtube', category='video', content_type='vod_transcript')
 *              + Firestore `videos` collection (tournament linkage)
 * Scheduler:   pokedojo-youtube-vods-daily (ENABLED)
 * Discovery:   Fetches upload playlists, filters for TCG content.
 * Work:        Fetches transcript + video details, links to tournament, writes to BQ.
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
import type { TournamentRef, YouTubeApiClient } from "../youtube/index.js";
import type { TranscriptService } from "../youtube/index.js";

import { stableContentHash } from "../bigquery/schema.js";
import { isOnTopic } from "../content-filter.js";
import { matchVideoToTournament } from "../youtube/index.js";

// --- Watermark ---

export interface YouTubeVodConfig {
  /** Channel upload playlist IDs to scan */
  readonly playlistIds: readonly string[];
  /** Known tournaments for matching (loaded from BQ before dispatch) */
  readonly tournaments: readonly TournamentRef[];
}

// --- Config ---

interface VodWatermark {
  readonly processedVideoIds: readonly string[];
  readonly syncedAt: string;
}

// --- Constants ---

const TCG_TITLE_FILTER = /pok[eé]mon\s+tcg/i;
const VS_FILTER = /\bvs\.?\b/i;

// --- Title parsing ---

interface ParsedPlayers {
  readonly player1: null | string;
  readonly player2: null | string;
  readonly stage: null | string;
}

/** Parse ISO 8601 duration (PT1H2M3S) to seconds */
function parseDuration(iso: string): number {
  const match = /PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/.exec(iso);
  if (!match) return 0;
  const hours = parseInt(match[1] ?? "0", 10);
  const minutes = parseInt(match[2] ?? "0", 10);
  const seconds = parseInt(match[3] ?? "0", 10);
  return hours * 3600 + minutes * 60 + seconds;
}

/**
 * Extract player names and stage from a VOD title.
 * Common formats:
 * - "Player A vs Player B - Pokémon TCG Finals | 2026 Utrecht Regional"
 * - "Player A vs. Player B | Top 8 | 2026 Melbourne International"
 */
function parsePlayers(title: string): ParsedPlayers {
  // Stage detection
  const stageMatch =
    /\b(finals?|top\s*\d+|semi[- ]?finals?|quarter[- ]?finals?|round\s+\d+|swiss\s+r?\d+|day\s+\d+)\b/i.exec(title);
  const stage = stageMatch?.[1] ?? null;

  // Player extraction: "Player A vs Player B"
  const vsMatch = /^(.+?)\s+vs\.?\s+(.+?)(?:\s*[-|])/i.exec(title);
  if (vsMatch) {
    return {
      player1: vsMatch[1].trim(),
      player2: vsMatch[2].trim(),
      stage,
    };
  }

  return { player1: null, player2: null, stage };
}

/** Slugify a string for tags */
function slugify(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

// --- Module-level state for discovery metadata ---

let lastDiscoveredIds: string[] = [];

// --- Factory ---

export const makeYouTubeVodSource = (deps: {
  bqIngest: BigQueryIngest;
  config: YouTubeVodConfig;
  transcript: TranscriptService;
  youtube: YouTubeApiClient;
}): Source => ({
  computeWatermark: (ctx: WatermarkContext) => {
    const prevWatermark = ctx.run.watermark as undefined | VodWatermark; // eslint-disable-line @typescript-eslint/consistent-type-assertions -- opaque watermark
    const discoveredIds = Array.isArray(ctx.run.metadata?.discoveredIds)
      ? (ctx.run.metadata.discoveredIds as string[]) // eslint-disable-line @typescript-eslint/consistent-type-assertions -- array from getDiscoveryMetadata
      : [];

    return Effect.succeed({
      processedVideoIds: [
        ...(prevWatermark?.processedVideoIds ?? []),
        ...discoveredIds,
      ],
      syncedAt: new Date().toISOString(),
    });
  },

  discover: (ctx: DiscoverContext<unknown>) =>
    Effect.gen(function* () {
      const watermark = ctx.lastRun?.watermark as undefined | VodWatermark; // eslint-disable-line @typescript-eslint/consistent-type-assertions -- opaque watermark
      const processedIds = new Set(watermark?.processedVideoIds ?? []);

      const allUnits: WorkUnit[] = [];

      for (const playlistId of deps.config.playlistIds) {
        let pageToken: string | undefined;
        let pages = 0;
        const maxPages = 5; // Safety cap

        do {
          const page = yield* Effect.mapError(
            deps.youtube.getPlaylistItems(playlistId, pageToken),
            (e) =>
              new DiscoverError({
                cause: e,
                message: `YouTube playlist fetch failed: ${e.message}`,
                source: "youtube-vods",
              }),
          );

          for (const item of page.items) {
            // Filter: only TCG match videos (must have "vs" for player matchups)
            if (!TCG_TITLE_FILTER.test(item.title)) continue;
            if (!VS_FILTER.test(item.title)) continue;
            if (!isOnTopic(item.title).pass) continue;
            // Skip already processed
            if (processedIds.has(item.videoId)) continue;

            allUnits.push({
              id: item.videoId,
              metadata: {
                channelId: item.channelId,
                channelTitle: item.channelTitle,
                publishedAt: item.publishedAt,
                title: item.title,
              },
            });
          }

          pageToken = page.nextPageToken ?? undefined;
          pages++;
        } while (pageToken && pages < maxPages);
      }

      lastDiscoveredIds = allUnits.map((u) => u.id);
      return allUnits;
    }),

  getDiscoveryMetadata: () => ({ discoveredIds: [...lastDiscoveredIds] }),

  name: "youtube-vods",

  work: (unit: WorkUnit, ctx: WorkContext): Effect.Effect<WorkResult, WorkError> =>
    Effect.gen(function* () {
      const meta =
        unit.metadata != null && typeof unit.metadata === "object"
          ? (unit.metadata as Record<string, unknown>) // eslint-disable-line @typescript-eslint/consistent-type-assertions -- narrowed via typeof
          : {};

      const videoId = unit.id;
      const title = typeof meta.title === "string" ? meta.title : "";

      // 1. Fetch video details
      const details = yield* Effect.mapError(
        deps.youtube.getVideoDetails([videoId]),
        (e) => new WorkError(`Failed to get video details for ${videoId}: ${e.message}`, e),
      );
      const video = details[0];
      if (!video) {
        return yield* Effect.fail(new WorkError(`No video details returned for ${videoId}`));
      }

      // 2. Fetch transcript (null if unavailable)
      const transcript = yield* Effect.mapError(
        deps.transcript.getTranscript(videoId),
        (e) => new WorkError(`Transcript fetch failed for ${videoId}: ${e.message}`, e),
      );

      // 3. Parse title for players/stage
      const parsed = parsePlayers(title || video.title);

      // 4. Match to tournament
      const match = matchVideoToTournament(
        title || video.title,
        deps.config.tournaments,
      );

      // 5. Build BQ row
      const durationSeconds = parseDuration(video.durationIso);
      const tags: string[] = [];
      if (parsed.stage) tags.push(slugify(parsed.stage));
      if (parsed.player1) tags.push(slugify(parsed.player1));
      if (parsed.player2) tags.push(slugify(parsed.player2));

      const vodMetadata = {
        channel_id: video.channelId,
        channel_name: video.channelTitle,
        duration_seconds: durationSeconds,
        like_count: video.likeCount,
        player1: parsed.player1,
        player2: parsed.player2,
        stage: parsed.stage,
        thumbnail_url: video.thumbnailUrl,
        tournament_id: match?.tournamentId ?? null,
        tournament_name: match?.tournamentName ?? null,
        transcript_text: transcript,
        video_id: videoId,
        view_count: video.viewCount,
      };

      const hash = stableContentHash(vodMetadata);

      const row: RawItemRow = {
        category: "video",
        content_hash: hash,
        content_type: "vod_transcript",
        ingested_at: new Date().toISOString(),
        metadata: vodMetadata,
        published_at: video.publishedAt,
        row_id: `youtube:vod:${videoId}:${ctx.runId}`,
        run_id: ctx.runId,
        source: "youtube",
        source_item_id: videoId,
        tags,
        title: video.title,
      };

      // 6. Write to BQ
      const result = yield* Effect.mapError(
        deps.bqIngest.mergeItems([row], ["source_item_id", "source", "content_type"]),
        (e) => new WorkError(`BQ write failed for VOD ${videoId}: ${String(e)}`, e),
      );

      return { rowsWritten: result.insertedCount + result.updatedCount };
    }),
});
