import { Effect } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { BigQueryIngest } from "../bigquery/ingest.js";
import type { YouTubeApiClient } from "../youtube/index.js";
import type { TranscriptService } from "../youtube/index.js";

import { makeYouTubeVodSource } from "./youtube-vod-source.js";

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
  playlistIds: ["UUFctpiB_Ber2lkTDOWCgMjg"],
  tournaments: [
    { date: "2026-05-16", id: "535", title: "Regional Utrecht" },
    { date: "2026-03-01", id: "520", title: "International Melbourne" },
  ],
};

describe("youtube-vod-source", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });
  describe("discover", () => {
    it("discovers TCG videos from playlists, skipping non-TCG", async () => {
      vi.mocked(mockYouTube.getPlaylistItems).mockReturnValue(
        Effect.succeed({
          items: [
            {
              channelId: "UC123",
              channelTitle: "Play! Pokémon",
              description: "",
              publishedAt: "2026-05-16T12:00:00Z",
              thumbnailUrl: "https://img.youtube.com/thumb.jpg",
              title: "Player A vs Player B - Pokémon TCG Finals | 2026 Utrecht Regional Championships",
              videoId: "vid1",
            },
            {
              channelId: "UC123",
              channelTitle: "Play! Pokémon",
              description: "",
              publishedAt: "2026-05-16T13:00:00Z",
              thumbnailUrl: "https://img.youtube.com/thumb2.jpg",
              title: "Pokémon VGC Round 1 - Not TCG",
              videoId: "vid2",
            },
          ],
          nextPageToken: null,
          totalResults: 2,
        }),
      );

      const source = makeYouTubeVodSource({
        bqIngest: mockBq,
        config,
        transcript: mockTranscript,
        youtube: mockYouTube,
      });

      const units = await Effect.runPromise(
        source.discover({ lastRun: null, params: {} }),
      );

      expect(units).toHaveLength(1);
      expect(units[0].id).toBe("vid1");
    });

    it("skips previously processed video IDs", async () => {
      vi.mocked(mockYouTube.getPlaylistItems).mockReturnValue(
        Effect.succeed({
          items: [
            {
              channelId: "UC123",
              channelTitle: "Play! Pokémon",
              description: "",
              publishedAt: "2026-05-16T12:00:00Z",
              thumbnailUrl: "",
              title: "Pokémon TCG Finals",
              videoId: "vid1",
            },
          ],
          nextPageToken: null,
          totalResults: 1,
        }),
      );

      const source = makeYouTubeVodSource({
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
        source: "youtube-vods",
        startedAt: new Date(),
        status: "completed" as const,
        watermark: { processedVideoIds: ["vid1"], syncedAt: "2026-05-15T00:00:00Z" },
      };

      const units = await Effect.runPromise(
        source.discover({ lastRun, params: {} }),
      );

      expect(units).toHaveLength(0);
    });
  });

  describe("work", () => {
    it("fetches details + transcript, matches tournament, writes to BQ", async () => {
      vi.mocked(mockYouTube.getVideoDetails).mockReturnValue(
        Effect.succeed([
          {
            channelId: "UC123",
            channelTitle: "Play! Pokémon",
            commentCount: 5,
            description: "Tournament footage",
            durationIso: "PT15M30S",
            likeCount: 100,
            publishedAt: "2026-05-16T12:00:00Z",
            tags: ["pokemon"],
            thumbnailUrl: "https://img.youtube.com/thumb.jpg",
            title: "Player A vs Player B - Pokémon TCG Finals | 2026 Utrecht Regional Championships",
            videoId: "vid1",
            viewCount: 5000,
          },
        ]),
      );

      vi.mocked(mockTranscript.getTranscript).mockReturnValue(
        Effect.succeed([
          { duration: 3000, lang: "en", offset: 0, text: "Hello and welcome" },
          { duration: 2000, lang: "en", offset: 3000, text: "to the finals" },
        ]),
      );

      vi.mocked(mockBq.mergeItems).mockReturnValue(
        Effect.succeed({ insertedCount: 1, mergedCount: 1, updatedCount: 0 }),
      );

      const source = makeYouTubeVodSource({
        bqIngest: mockBq,
        config,
        transcript: mockTranscript,
        youtube: mockYouTube,
      });

      const result = await Effect.runPromise(
        source.work(
          {
            id: "vid1",
            metadata: {
              channelId: "UC123",
              channelTitle: "Play! Pokémon",
              publishedAt: "2026-05-16T12:00:00Z",
              title: "Player A vs Player B - Pokémon TCG Finals | 2026 Utrecht Regional Championships",
            },
          },
          { runId: "run-123", source: "youtube-vods" },
        ),
      );

      expect(result.rowsWritten).toBe(1);

      // Verify BQ was called with correct shape
      const mergeCall = vi.mocked(mockBq.mergeItems).mock.calls[0];
      const row = mergeCall[0][0];
      expect(row.content_type).toBe("vod_transcript");
      expect(row.source).toBe("youtube");
      expect(row.category).toBe("video");

      const meta = row.metadata as Record<string, unknown>; // eslint-disable-line @typescript-eslint/consistent-type-assertions -- test access
      expect(meta.tournament_id).toBe("535");
      expect(meta.tournament_name).toBe("Regional Utrecht");
      expect(meta.player1).toBe("Player A");
      expect(meta.player2).toBe("Player B");
      expect(meta.stage).toBe("Finals");
      expect(meta.transcript_text).toBe("Hello and welcome to the finals");
      expect(meta.transcript_entries).toEqual([
        { duration: 3000, lang: "en", offset: 0, text: "Hello and welcome" },
        { duration: 2000, lang: "en", offset: 3000, text: "to the finals" },
      ]);
      expect(meta.duration_seconds).toBe(930);
    });

    it("uses mergeItems with stable keys to prevent duplicate rows across runs", async () => {
      vi.mocked(mockYouTube.getVideoDetails).mockReturnValue(
        Effect.succeed([
          {
            channelId: "UC123",
            channelTitle: "Play! Pokémon",
            commentCount: 5,
            description: "Tournament footage",
            durationIso: "PT15M30S",
            likeCount: 100,
            publishedAt: "2026-05-16T12:00:00Z",
            tags: ["pokemon"],
            thumbnailUrl: "https://img.youtube.com/thumb.jpg",
            title: "Player A vs Player B - Pokémon TCG Finals | 2026 Utrecht Regional Championships",
            videoId: "vid1",
            viewCount: 5000,
          },
        ]),
      );

      vi.mocked(mockTranscript.getTranscript).mockReturnValue(
        Effect.succeed([
          { duration: 3000, lang: "en", offset: 0, text: "Hello and welcome" },
          { duration: 2000, lang: "en", offset: 3000, text: "to the finals" },
        ]),
      );

      vi.mocked(mockBq.mergeItems).mockReturnValue(
        Effect.succeed({ insertedCount: 1, mergedCount: 1, updatedCount: 0 }),
      );

      const source = makeYouTubeVodSource({
        bqIngest: mockBq,
        config,
        transcript: mockTranscript,
        youtube: mockYouTube,
      });

      await Effect.runPromise(
        source.work(
          {
            id: "vid1",
            metadata: {
              channelId: "UC123",
              channelTitle: "Play! Pokémon",
              publishedAt: "2026-05-16T12:00:00Z",
              title: "Player A vs Player B - Pokémon TCG Finals | 2026 Utrecht Regional Championships",
            },
          },
          { runId: "run-123", source: "youtube-vods" },
        ),
      );

      expect(mockBq.mergeItems).toHaveBeenCalledOnce();
      expect(mockBq.loadItems).not.toHaveBeenCalled();

      const mergeCall = vi.mocked(mockBq.mergeItems).mock.calls[0];
      const mergeKeys = mergeCall[1];
      expect(mergeKeys).toContain("source");
      expect(mergeKeys).toContain("source_item_id");
      expect(mergeKeys).toContain("content_type");
    });

    it("handles missing transcript gracefully", async () => {
      vi.mocked(mockYouTube.getVideoDetails).mockReturnValue(
        Effect.succeed([
          {
            channelId: "UC123",
            channelTitle: "Play! Pokémon",
            commentCount: 0,
            description: "",
            durationIso: "PT5M",
            likeCount: 10,
            publishedAt: "2026-05-16T12:00:00Z",
            tags: [],
            thumbnailUrl: "",
            title: "Pokémon TCG Match",
            videoId: "vid2",
            viewCount: 100,
          },
        ]),
      );

      vi.mocked(mockTranscript.getTranscript).mockReturnValue(Effect.succeed(null));
      vi.mocked(mockBq.mergeItems).mockReturnValue(
        Effect.succeed({ insertedCount: 0, mergedCount: 1, updatedCount: 1 }),
      );

      const source = makeYouTubeVodSource({
        bqIngest: mockBq,
        config,
        transcript: mockTranscript,
        youtube: mockYouTube,
      });

      const result = await Effect.runPromise(
        source.work(
          { id: "vid2", metadata: { title: "Pokémon TCG Match" } },
          { runId: "run-456", source: "youtube-vods" },
        ),
      );

      expect(result.rowsWritten).toBe(1);
      const row = vi.mocked(mockBq.mergeItems).mock.calls[0][0][0];
      const meta = row.metadata as Record<string, unknown>; // eslint-disable-line @typescript-eslint/consistent-type-assertions -- test access
      expect(meta.transcript_text).toBeNull();
    });
  });
});
