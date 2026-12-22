/**
 * youtube-creators source — channel-scoped discovery of uploads from a fixed
 * list of competitive Pokémon TCG creators (AzulGG, OmniPoke, Tricky Gym, …).
 *
 * Destination: BQ (source='youtube', category='video', content_type='community_video')
 * Scheduler:   pokedojo-youtube-creators-daily
 * Discovery:   Resolves each channel's uploads playlist via the channels
 *              endpoint (forHandle), then paginates playlist items.
 * Work:        Fetches video details + transcript, writes to BQ via a batched append.
 */
import type {
  Source,
  WorkContext,
  WorkResult,
} from "@pokedojo/ingest-framework/src/source.js";
import type { WorkUnit } from "@pokedojo/ingest-framework/src/types.js";

import {
  createWatermarkedSource,
  DiscoverError,
  WorkError,
} from "@pokedojo/ingest-framework";
import { Effect } from "effect";

import type { BigQueryIngest } from "../bigquery/ingest.js";
import type { RawItemRow } from "../bigquery/schema.js";
import type { TranscriptEntry, TranscriptService, YouTubeApiClient } from "../youtube/index.js";

import { stableContentHash } from "../bigquery/schema.js";
import { isOnTopic } from "../content-filter.js";
import { flattenTranscript } from "../youtube/index.js";

// --- Config ---

export interface YouTubeCreatorsConfig {
  /** Channel handles (with `@`) + display titles */
  readonly channels: readonly { readonly handle: string; readonly title: string }[];
  /** Playlist pages scanned per channel per run (default 3) */
  readonly maxPagesPerChannel?: number;
}

// --- Constants ---

const DEFAULT_MAX_PAGES = 3;

// --- Helpers ---

/** Parse ISO 8601 duration (PT1H2M3S) to seconds */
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

export const makeYouTubeCreatorsSource = (deps: {
  bqIngest: BigQueryIngest;
  config: YouTubeCreatorsConfig;
  transcript: TranscriptService;
  youtube: YouTubeApiClient;
}): Source =>
  createWatermarkedSource({
    discoverItems: (_ctx) =>
      Effect.gen(function* () {
        const seenIds = new Set<string>();
        const allUnits: WorkUnit[] = [];

        const discoverChannel = (
          channel: { readonly handle: string; readonly title: string },
        ): Effect.Effect<WorkUnit[], DiscoverError> =>
          Effect.gen(function* () {
            const maxPages = deps.config.maxPagesPerChannel ?? DEFAULT_MAX_PAGES;
            const units: WorkUnit[] = [];

            const playlistId = yield* Effect.mapError(
              deps.youtube.getChannelUploadsPlaylistByHandle(channel.handle),
              (e) =>
                new DiscoverError({
                  cause: e,
                  message: `Failed to resolve uploads playlist for ${channel.handle}: ${e.message}`,
                  source: "youtube-creators",
                }),
            );

            let pageToken: string | undefined;
            let pages = 0;
            do {
              const page = yield* Effect.mapError(
                deps.youtube.getPlaylistItems(playlistId, pageToken),
                (e) =>
                  new DiscoverError({
                    cause: e,
                    message: `Failed to fetch playlist for ${channel.handle}: ${e.message}`,
                    source: "youtube-creators",
                  }),
              );

              for (const item of page.items) {
                if (seenIds.has(item.videoId)) continue;
                seenIds.add(item.videoId);
                units.push({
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

            return units;
          });

        for (const channel of deps.config.channels) {
          // A channel that fails to resolve (bad handle, API error) is skipped
          // with a warning — one bad handle shouldn't starve the other channels
          const channelUnits = yield* discoverChannel(channel).pipe(
            Effect.catchAll((e) =>
              Effect.logWarning(`[youtube-creators] skipping ${channel.handle}: ${e.message}`).pipe(
                Effect.as([]),
              ),
            ),
          );
          allUnits.push(...channelUnits);
        }

        return allUnits;
      }),

    displayName: "YouTube",
    // Alternating discovery sets observed at 971 and 627 ids (union 1,603)
    // exceed the 1,000-id default and would evict ids for refetch.
    maxWatermarkIds: 5000,
    name: "youtube-creators",

    work: (unit: WorkUnit, ctx: WorkContext): Effect.Effect<WorkResult, WorkError> =>
      Effect.gen(function* () {
        const videoId = unit.id;

        // 1. Fetch video details
        const details = yield* Effect.mapError(
          deps.youtube.getVideoDetails([videoId]),
          (e) => new WorkError(`Failed to get video details for ${videoId}: ${e.message}`, e),
        );
        const video = details[0];
        if (!video) {
          return yield* Effect.fail(new WorkError(`No video details returned for ${videoId}`));
        }

        // 2. Topic filter — skip off-topic content
        const topicCheck = isOnTopic(video.title);
        if (!topicCheck.pass) {
          yield* Effect.logInfo(`Blocked off-topic video: "${video.title}" (reason: ${topicCheck.reason})`);
          return { rowsWritten: 0, skipped: "off-topic" };
        }

        // 3. Fetch transcript
        const transcriptEntries: null | readonly TranscriptEntry[] = yield* Effect.mapError(
          deps.transcript.getTranscript(videoId),
          (e) => new WorkError(`Transcript fetch failed for ${videoId}: ${e.message}`, e),
        );

        // 4. Build metadata + row
        const now = new Date().toISOString();
        const creatorMetadata = {
          channel_id: video.channelId,
          channel_name: video.channelTitle,
          comment_count: video.commentCount,
          duration_seconds: parseDuration(video.durationIso),
          like_count: video.likeCount,
          thumbnail_url: video.thumbnailUrl,
          transcript_entries: transcriptEntries,
          transcript_text: transcriptEntries ? flattenTranscript(transcriptEntries) : null,
          video_id: videoId,
          view_count: video.viewCount,
        };

        const hash = stableContentHash(creatorMetadata);

        const row: RawItemRow = {
          category: "video",
          content_hash: hash,
          content_type: "community_video",
          ingested_at: now,
          metadata: creatorMetadata,
          published_at: video.publishedAt,
          row_id: `youtube:creator:${videoId}`,
          run_id: ctx.runId,
          source: "youtube",
          source_item_id: videoId,
          tags: [slugify(video.channelTitle)],
          title: video.title,
        };

        // 5. Write to BQ
        const result = yield* Effect.mapError(
          deps.bqIngest.appendItems([row]),
          (e) => new WorkError(`BQ write failed for creator video ${videoId}: ${String(e)}`, e),
        );

        return { rowsWritten: result.appendedCount };
      }),
  });
