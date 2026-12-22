import { Effect } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { BigQueryIngest } from "../bigquery/ingest.js";
import type { YouTubeApiClient } from "../youtube/index.js";
import type { TranscriptService } from "../youtube/index.js";

import { makeYouTubeCommunitySource } from "./youtube-community-source.js";

const mockYouTube: YouTubeApiClient = {
  getChannelUploadsPlaylistByHandle: vi.fn(),
  getPlaylistItems: vi.fn(),
  getVideoDetails: vi.fn(),
  searchVideos: vi.fn(),
};

const mockTranscript: TranscriptService = {
  getTranscript: vi.fn(),
};

const mockBq: BigQueryIngest = {
  appendItems: vi.fn(),
};

const config = {
  queries: ["pokemon tcg competitive", "pokemon tcg deck profile"],
  refreshWindowDays: 7,
};

/** A work unit is now a chunk of videos, written in one batched append. */
function chunkUnit(...videos: readonly { isRefresh?: boolean; videoId: string }[]) {
  return { id: "batch-0", metadata: { videos } };
}

describe("youtube-community-source", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });
  describe("discover", () => {
    it("discovers new videos from search queries", async () => {
      vi.mocked(mockYouTube.searchVideos).mockReturnValue(
        Effect.succeed({
          items: [
            {
              channelId: "UC-creator",
              channelTitle: "TCG Creator",
              description: "My deck profile",
              publishedAt: "2026-06-10T12:00:00Z",
              thumbnailUrl: "https://img.youtube.com/t1.jpg",
              title: "Best Charizard Deck Profile 2026",
              videoId: "comm1",
            },
          ],
          nextPageToken: null,
          totalResults: 1,
        }),
      );

      const source = makeYouTubeCommunitySource({
        bqIngest: mockBq,
        config,
        transcript: mockTranscript,
        youtube: mockYouTube,
      });

      const units = await Effect.runPromise(
        source.discover({ lastRun: null, params: {} }),
      );

      // Called once per query
      expect(vi.mocked(mockYouTube.searchVideos)).toHaveBeenCalledTimes(2);
      // Deduplicates across queries, then chunks into one unit per batch
      expect(units.length).toBeGreaterThanOrEqual(1);
      expect(units[0].id).toBe("batch-0");
      expect(units[0].metadata).toMatchObject({
        videos: [expect.objectContaining({ isRefresh: false, videoId: "comm1" })],
      });
    });

    it("includes refresh candidates from watermark", async () => {
      vi.mocked(mockYouTube.searchVideos).mockReturnValue(
        Effect.succeed({ items: [], nextPageToken: null, totalResults: 0 }),
      );

      const source = makeYouTubeCommunitySource({
        bqIngest: mockBq,
        config,
        transcript: mockTranscript,
        youtube: mockYouTube,
      });

      const lastRun = {
        completedAt: new Date(),
        errors: [],
        id: "run-1",
        itemsFailed: 0,
        itemsProcessed: 1,
        source: "youtube-community",
        startedAt: new Date(),
        status: "completed" as const,
        watermark: {
          discoveredVideos: [
            { discoveredAt: new Date().toISOString(), videoId: "refresh1" },
            // Old video beyond refresh window — should be excluded
            { discoveredAt: "2020-01-01T00:00:00Z", videoId: "old-video" },
          ],
          syncedAt: new Date().toISOString(),
        },
      };

      const units = await Effect.runPromise(
        source.discover({ lastRun, params: {} }),
      );

      // Refresh candidates travel inside the chunk unit's videos array.
      const videos = units.flatMap((u) => {
        const m = u.metadata as Record<string, unknown> | undefined; // eslint-disable-line @typescript-eslint/consistent-type-assertions -- test access
        return Array.isArray(m?.videos) ? m.videos : [];
      });
      const refreshVideoIds = videos
        .map((v) => {
          if (v == null || typeof v !== "object") return null;
          const r: Record<string, unknown> = { ...v };
          return r.isRefresh === true && typeof r.videoId === "string" ? r.videoId : null;
        })
        .filter((id): id is string => id !== null);
      expect(refreshVideoIds).toEqual(["refresh1"]);
    });
  });

  describe("computeWatermark", () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it("accumulates videos from previous watermark and prunes entries older than the refresh window", async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-12-21T12:00:00.000Z"));
      const source = makeYouTubeCommunitySource({
        bqIngest: mockBq,
        config,
        transcript: mockTranscript,
        youtube: mockYouTube,
      });

      const result = await Effect.runPromise(
        source.computeWatermark!({
          params: {},
          previousWatermark: {
            discoveredVideos: [
              { discoveredAt: "2026-12-18T12:00:00.000Z", videoId: "retained" },
              { discoveredAt: "2026-12-10T12:00:00.000Z", videoId: "expired" },
              { discoveredAt: "2026-12-20T12:00:00.000Z", videoId: "rediscovered" },
            ],
            syncedAt: "2026-12-20T12:00:00.000Z",
          },
          run: {
            completedAt: new Date("2026-12-21T12:00:00.000Z"),
            errors: [],
            id: "run-2",
            itemsFailed: 0,
            itemsProcessed: 1,
            metadata: { discoveredIds: ["rediscovered", "fresh"] },
            source: "youtube-community",
            startedAt: new Date("2026-12-21T12:00:00.000Z"),
            status: "completed",
          },
          succeededIds: ["batch-0"],
        }),
      );

      expect(result.discoveredVideos).toEqual([
        { discoveredAt: "2026-12-18T12:00:00.000Z", videoId: "retained" },
        { discoveredAt: "2026-12-21T12:00:00.000Z", videoId: "rediscovered" },
        { discoveredAt: "2026-12-21T12:00:00.000Z", videoId: "fresh" },
      ]);
      expect(result.syncedAt).toBe("2026-12-21T12:00:00.000Z");
    });
  });

  describe("work", () => {
    it("fetches details + transcript for new video, merges to BQ", async () => {
      vi.mocked(mockYouTube.getVideoDetails).mockReturnValue(
        Effect.succeed([
          {
            channelId: "UC-creator",
            channelTitle: "TCG Creator",
            commentCount: 20,
            description: "Deck profile",
            durationIso: "PT12M45S",
            likeCount: 200,
            publishedAt: "2026-06-10T12:00:00Z",
            tags: ["pokemon", "tcg"],
            thumbnailUrl: "https://img.youtube.com/t1.jpg",
            title: "Best Charizard Deck Profile 2026",
            videoId: "comm1",
            viewCount: 15000,
          },
        ]),
      );

      vi.mocked(mockTranscript.getTranscript).mockReturnValue(
        Effect.succeed([
          { duration: 3000, lang: "en", offset: 0, text: "Today we're looking at" },
          { duration: 2000, lang: "en", offset: 3000, text: "Charizard ex" },
        ]),
      );

      vi.mocked(mockBq.appendItems).mockReturnValue(
        Effect.succeed({ appendedCount: 1, collapsedCount: 0 }),
      );

      const source = makeYouTubeCommunitySource({
        bqIngest: mockBq,
        config,
        transcript: mockTranscript,
        youtube: mockYouTube,
      });

      const result = await Effect.runPromise(
        source.work(chunkUnit({ isRefresh: false, videoId: "comm1" }), {
          runId: "run-789",
          source: "youtube-community",
        }),
      );

      expect(result.rowsWritten).toBe(1);

      const appendCall = vi.mocked(mockBq.appendItems).mock.calls[0];
      const row = appendCall[0][0];
      expect(row.content_type).toBe("community_video");
      expect(row.source).toBe("youtube");
      expect(row.row_id).toBe("youtube:community:comm1");

      const meta = row.metadata as Record<string, unknown>; // eslint-disable-line @typescript-eslint/consistent-type-assertions -- test access
      expect(meta.transcript_text).toBe("Today we're looking at Charizard ex");
      expect(meta.transcript_entries).toEqual([
        { duration: 3000, lang: "en", offset: 0, text: "Today we're looking at" },
        { duration: 2000, lang: "en", offset: 3000, text: "Charizard ex" },
      ]);
      expect(meta.view_count).toBe(15000);
      expect(meta.duration_seconds).toBe(765);
    });

    it("skips transcript for refresh-only videos", async () => {
      vi.mocked(mockYouTube.getVideoDetails).mockReturnValue(
        Effect.succeed([
          {
            channelId: "UC-creator",
            channelTitle: "TCG Creator",
            commentCount: 25,
            description: "",
            durationIso: "PT10M",
            likeCount: 250,
            publishedAt: "2026-06-08T12:00:00Z",
            tags: [],
            thumbnailUrl: "",
            title: "Old Video Getting Refreshed",
            videoId: "refresh1",
            viewCount: 20000,
          },
        ]),
      );

      vi.mocked(mockBq.appendItems).mockReturnValue(
        Effect.succeed({ appendedCount: 1, collapsedCount: 0 }),
      );

      const source = makeYouTubeCommunitySource({
        bqIngest: mockBq,
        config,
        transcript: mockTranscript,
        youtube: mockYouTube,
      });

      const result = await Effect.runPromise(
        source.work(chunkUnit({ isRefresh: true, videoId: "refresh1" }), {
          runId: "run-999",
          source: "youtube-community",
        }),
      );

      expect(result.rowsWritten).toBe(1);
      // Transcript should NOT have been called for refresh
      expect(vi.mocked(mockTranscript.getTranscript)).not.toHaveBeenCalled();

      const row = vi.mocked(mockBq.appendItems).mock.calls[0][0][0];
      const meta = row.metadata as Record<string, unknown>; // eslint-disable-line @typescript-eslint/consistent-type-assertions -- test access
      expect(meta.transcript_text).toBeNull();
    });

    it("writes a whole chunk in ONE batched appendItems call", async () => {
      vi.mocked(mockYouTube.getVideoDetails).mockReturnValue(
        Effect.succeed([
          {
            channelId: "UC-creator",
            channelTitle: "TCG Creator",
            commentCount: 1,
            description: "",
            durationIso: "PT5M",
            likeCount: 10,
            publishedAt: "2026-06-10T12:00:00Z",
            tags: [],
            thumbnailUrl: "",
            title: "Best Charizard Deck Profile 2026",
            videoId: "comm1",
            viewCount: 100,
          },
          {
            channelId: "UC-creator",
            channelTitle: "TCG Creator",
            commentCount: 2,
            description: "",
            durationIso: "PT6M",
            likeCount: 11,
            publishedAt: "2026-06-11T12:00:00Z",
            tags: [],
            thumbnailUrl: "",
            title: "Dragapult Deck Profile 2026",
            videoId: "comm2",
            viewCount: 200,
          },
        ]),
      );
      vi.mocked(mockBq.appendItems).mockReturnValue(
        Effect.succeed({ appendedCount: 2, collapsedCount: 0 }),
      );

      const source = makeYouTubeCommunitySource({
        bqIngest: mockBq,
        config,
        transcript: mockTranscript,
        youtube: mockYouTube,
      });

      const result = await Effect.runPromise(
        source.work(
          chunkUnit({ isRefresh: false, videoId: "comm1" }, { isRefresh: false, videoId: "comm2" }),
          { runId: "run-batch", source: "youtube-community" },
        ),
      );

      expect(result.rowsWritten).toBe(2);
      // One batched API call for details, and ONE append for the chunk.
      expect(vi.mocked(mockYouTube.getVideoDetails)).toHaveBeenCalledWith(["comm1", "comm2"]);
      expect(mockBq.appendItems).toHaveBeenCalledOnce();
      const [rows] = vi.mocked(mockBq.appendItems).mock.calls[0];
      expect(rows).toHaveLength(2);
      expect(rows.map((r: { source_item_id: string }) => r.source_item_id)).toEqual(["comm1", "comm2"]);
      expect(rows.map((r: { row_id: string }) => r.row_id)).toEqual([
        "youtube:community:comm1",
        "youtube:community:comm2",
      ]);
    });
  });
});
