/**
 * youtube-vods source — Discovers and ingests tournament match footage
 * from official Pokémon TCG channels (Play! Pokémon, Top Cut).
 *
 * Destination: BQ (source='youtube', category='video', content_type='vod_transcript')
 *              + Firestore `videos` collection (tournament linkage)
 * Scheduler:   pokedojo-youtube-vods-daily (ENABLED)
 * Discovery:   Scans configured season upload playlists, filters for TCG content,
 *              skips already-ingested video ids, and emits one work unit per
 *              matching video.
 * Work:        Fetches transcript + video details, links to tournament, writes to BQ.
 */
import type {
  WorkContext,
  WorkResult,
} from "@pokedojo/ingest-framework/src/source.js";
import type { WorkUnit } from "@pokedojo/ingest-framework/src/types.js";

import {
  createWatermarkedSource,
  DiscoverError,
  type WatermarkedDiscoverContext,
  WorkError,
} from "@pokedojo/ingest-framework";
import { Effect } from "effect";

import type { BigQueryClient } from "../bigquery/client.js";
import type { BigQueryIngest } from "../bigquery/ingest.js";
import type { RawItemRow } from "../bigquery/schema.js";
import type { TournamentRef, YouTubeApiClient } from "../youtube/index.js";
import type { TranscriptService } from "../youtube/index.js";

import { readLatestRawItems } from "../bigquery/reader.js";
import { stableContentHash } from "../bigquery/schema.js";
import { isOnTopic } from "../content-filter.js";
import { flattenTranscript, matchVideoToTournament } from "../youtube/index.js";

// --- Watermark ---

export interface YouTubeVodConfig {
  /** Channel upload playlist IDs to scan */
  readonly playlistIds: readonly string[];
  /** Known tournaments for matching (loaded from BQ before dispatch) */
  readonly tournaments: readonly TournamentRef[];
}

// --- Constants ---

export const YOUTUBE_VOD_PLAYLIST_IDS = [
  "PL1ZXmduPrAdk4aMFw0JTOtry_ahbq8ZUR", // 2026 Season
  "PLKlaP0LE8p6Q", // 2027 Season
] as const;

const TCG_TITLE_FILTER = /pok[eé]mon\s+tcg/i;
const VS_FILTER = /\bvs\.?\b/i;
/** Concurrent transcript fetches within one work unit. */
const TRANSCRIPT_FETCH_CONCURRENCY = 5;
/** Upper bound for existing VOD identities loaded from BigQuery latest rows. */
const EXISTING_VOD_LOOKUP_LIMIT = 100_000;

/**
 * Raw-item identity for YouTube VOD transcript rows. Discovery's existing-item
 * lookup and work()'s row writer share this so the skip filter cannot drift
 * from the written identity.
 */
const YOUTUBE_VOD_IDENTITY = {
  contentType: "vod_transcript",
  source: "youtube",
} as const;

export const loadExistingYouTubeVodIds = (
  client: BigQueryClient,
): Effect.Effect<ReadonlySet<string>, DiscoverError> =>
  readLatestRawItems(client, {
    limit: EXISTING_VOD_LOOKUP_LIMIT,
    slice: {
      contentTypes: [YOUTUBE_VOD_IDENTITY.contentType],
      sources: [YOUTUBE_VOD_IDENTITY.source],
    },
  }).pipe(
    Effect.map((rows) => new Set(rows.map((row) => row.source_item_id))),
    Effect.mapError(
      (cause) =>
        new DiscoverError({
          cause,
          message: `Failed to load existing YouTube VOD identities: ${cause.message}`,
          source: "youtube-vods",
        }),
    ),
  );

// --- Title parsing ---

interface BatchVideo extends Record<string, unknown> {
  readonly channelId: string;
  readonly channelTitle: string;
  readonly publishedAt: string;
  readonly title: string;
  readonly videoId: string;
}

interface ParsedPlayers {
  readonly player1: null | string;
  readonly player2: null | string;
  readonly stage: null | string;
}

function isBatchVideo(value: unknown): value is BatchVideo {
  if (value == null || typeof value !== "object") return false;
  const record: Record<string, unknown> = { ...value };
  return typeof record.videoId === "string" && record.videoId !== "";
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

// --- Factory ---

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

/** Read the videos carried by a work unit. */
function readBatchVideos(unit: WorkUnit): readonly BatchVideo[] {
  const raw = unit.metadata;
  const record: Record<string, unknown> = raw != null && typeof raw === "object" ? { ...raw } : {};
  const videos = Array.isArray(record.videos) ? record.videos : [];
  return videos.filter(isBatchVideo);
}

/** Slugify a string for tags */
function slugify(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export const makeYouTubeVodSource = (deps: {
  bqIngest: BigQueryIngest;
  config: YouTubeVodConfig;
  existingVideoIds: () => Effect.Effect<ReadonlySet<string>, DiscoverError>;
  transcript: TranscriptService;
  youtube: YouTubeApiClient;
}) =>
  createWatermarkedSource({
    discoverItems: (_ctx: WatermarkedDiscoverContext<unknown>) =>
      Effect.gen(function* () {
        const allUnits: WorkUnit[] = [];
        const existingVideoIds = yield* deps.existingVideoIds();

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
              if (existingVideoIds.has(item.videoId)) continue;

              allUnits.push({
                id: item.videoId,
                metadata: {
                  playlistId,
                  videos: [
                    {
                      channelId: item.channelId,
                      channelTitle: item.channelTitle,
                      publishedAt: item.publishedAt,
                      title: item.title,
                      videoId: item.videoId,
                    },
                  ],
                },
              });
            }

            pageToken = page.nextPageToken ?? undefined;
            pages++;
          } while (pageToken && pages < maxPages);
        }

        return allUnits;
      }),

    displayName: "YouTube",
    name: "youtube-vods",

    work: (unit: WorkUnit, ctx: WorkContext): Effect.Effect<WorkResult, WorkError> =>
      Effect.gen(function* () {
        const videos = readBatchVideos(unit);
        const videoIds = videos.map((v) => v.videoId);

        // One batched API call for the work unit.
        const details = yield* Effect.mapError(
          deps.youtube.getVideoDetails(videoIds),
          (e) => new WorkError(`Failed to get video details for ${unit.id}: ${e.message}`, e),
        );
        const byId = new Map(details.map((video) => [video.videoId ?? "", video]));

        // Transcripts are the slow part (browser fetch), so fan out with a cap.
        const transcripts = yield* Effect.all(
          videos.map((candidate) =>
            deps.transcript
              .getTranscript(candidate.videoId)
              .pipe(
                Effect.map((entries) => ({ entries, videoId: candidate.videoId })),
                Effect.mapError(
                  (e) => new WorkError(`Transcript fetch failed for ${candidate.videoId}: ${e.message}`, e),
                ),
              ),
          ),
          { concurrency: TRANSCRIPT_FETCH_CONCURRENCY },
        );
        const transcriptById = new Map(transcripts.map((t) => [t.videoId, t.entries]));

        const rows: RawItemRow[] = [];
        for (const candidate of videos) {
          const video = byId.get(candidate.videoId);
          if (!video) continue;

          const transcriptEntries = transcriptById.get(candidate.videoId) ?? null;
          const parsed = parsePlayers(candidate.title || video.title);
          const match = matchVideoToTournament(candidate.title || video.title, deps.config.tournaments);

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
            transcript_entries: transcriptEntries,
            transcript_text: transcriptEntries ? flattenTranscript(transcriptEntries) : null,
            video_id: candidate.videoId,
            view_count: video.viewCount,
          };

          rows.push({
            category: "video",
            content_hash: stableContentHash(vodMetadata),
            content_type: YOUTUBE_VOD_IDENTITY.contentType,
            ingested_at: new Date().toISOString(),
            metadata: vodMetadata,
            published_at: video.publishedAt,
            // Stable across runs — a run-scoped row_id defeats de-duplication
            // entirely (ADR 0010, rule 2).
            row_id: `youtube:vod:${candidate.videoId}`,
            run_id: ctx.runId,
            source: YOUTUBE_VOD_IDENTITY.source,
            source_item_id: candidate.videoId,
            tags,
            title: video.title,
          });
        }

        if (rows.length === 0) {
          return { rowsWritten: 0 };
        }

        // One append for the work unit instead of one per video.
        const result = yield* Effect.mapError(
          deps.bqIngest.appendItems(rows),
          (e) => new WorkError(`BQ write failed for VOD batch ${unit.id}: ${String(e)}`, e),
        );

        return { rowsWritten: result.appendedCount };
      }),
  });
