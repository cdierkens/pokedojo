import { Effect } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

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
  loadItems: vi.fn(),
  mergeItems: vi.fn(),
};

const config = {
  queries: ["pokemon tcg competitive", "pokemon tcg deck profile"],
  refreshWindowDays: 7,
};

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
      // Deduplicates across queries
      expect(units.length).toBeGreaterThanOrEqual(1);
      expect(units[0].id).toBe("comm1");
      const meta = units[0].metadata!;
      expect(meta.isRefresh).toBe(false);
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

      const refreshUnits = units.filter((u) => {
        const m = u.metadata as Record<string, unknown> | undefined; // eslint-disable-line @typescript-eslint/consistent-type-assertions -- test access
        return m?.isRefresh === true;
      });
      expect(refreshUnits).toHaveLength(1);
      expect(refreshUnits[0].id).toBe("refresh1");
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

      vi.mocked(mockBq.mergeItems).mockReturnValue(
        Effect.succeed({ insertedCount: 0, mergedCount: 1, updatedCount: 1 }),
      );

      const source = makeYouTubeCommunitySource({
        bqIngest: mockBq,
        config,
        transcript: mockTranscript,
        youtube: mockYouTube,
      });

      const result = await Effect.runPromise(
        source.work(
          {
            id: "comm1",
            metadata: {
              channelId: "UC-creator",
              channelTitle: "TCG Creator",
              isRefresh: false,
              publishedAt: "2026-06-10T12:00:00Z",
              title: "Best Charizard Deck Profile 2026",
            },
          },
          { runId: "run-789", source: "youtube-community" },
        ),
      );

      expect(result.rowsWritten).toBe(1);

      const mergeCall = vi.mocked(mockBq.mergeItems).mock.calls[0];
      const row = mergeCall[0][0];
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

      // Verify merge keys
      expect(mergeCall[1]).toEqual(["source_item_id", "source", "content_type"]);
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

      vi.mocked(mockBq.mergeItems).mockReturnValue(
        Effect.succeed({ insertedCount: 0, mergedCount: 1, updatedCount: 1 }),
      );

      const source = makeYouTubeCommunitySource({
        bqIngest: mockBq,
        config,
        transcript: mockTranscript,
        youtube: mockYouTube,
      });

      const result = await Effect.runPromise(
        source.work(
          { id: "refresh1", metadata: { isRefresh: true } },
          { runId: "run-999", source: "youtube-community" },
        ),
      );

      expect(result.rowsWritten).toBe(1);
      // Transcript should NOT have been called for refresh
      expect(vi.mocked(mockTranscript.getTranscript)).not.toHaveBeenCalled();

      const row = vi.mocked(mockBq.mergeItems).mock.calls[0][0][0];
      const meta = row.metadata as Record<string, unknown>; // eslint-disable-line @typescript-eslint/consistent-type-assertions -- test access
      expect(meta.transcript_text).toBeNull();
    });
  });
});
