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
  appendItems: vi.fn(),
};

const config = {
  playlistIds: ["UUFctpiB_Ber2lkTDOWCgMjg"],
  tournaments: [
    { date: "2026-05-16", id: "535", title: "Regional Utrecht" },
    { date: "2026-03-01", id: "520", title: "International Melbourne" },
  ],
};

const VID1 = {
  channelId: "UC123",
  channelTitle: "Play! Pokémon",
  publishedAt: "2026-05-16T12:00:00Z",
  title: "Player A vs Player B - Pokémon TCG Finals | 2026 Utrecht Regional Championships",
  videoId: "vid1",
};

const VID2 = {
  channelId: "UC123",
  channelTitle: "Play! Pokémon",
  publishedAt: "2026-05-16T13:00:00Z",
  title: "Pokémon TCG Match",
  videoId: "vid2",
};

/** Legacy multi-video work unit shape, kept for already-queued tasks. */
function batchUnit(...videos: readonly Record<string, unknown>[]) {
  return {
    id: "pl1:0",
    metadata: { playlistId: "pl1", videos },
  };
}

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

      // One unit per matching video, identified by the video id.
      expect(units).toHaveLength(1);
      expect(units[0].id).toBe("vid1");
      expect(units[0].metadata).toMatchObject({
        playlistId: config.playlistIds[0],
        videos: [
          expect.objectContaining({
            title: "Player A vs Player B - Pokémon TCG Finals | 2026 Utrecht Regional Championships",
            videoId: "vid1",
          }),
        ],
      });
    });

    const videoItem = (videoId: string, title = "Player A vs Player B - Pokémon TCG Finals") => ({
      channelId: "UC123",
      channelTitle: "Play! Pokémon",
      description: "",
      publishedAt: "2026-05-16T12:00:00Z",
      thumbnailUrl: "",
      title,
      videoId,
    });

    const completedRunWith = (processedIds: string[]) => ({
      completedAt: new Date(),
      errors: [],
      id: "run-1",
      itemsFailed: 0,
      itemsProcessed: processedIds.length,
      source: "youtube-vods",
      startedAt: new Date(),
      status: "completed" as const,
      watermark: { processedIds, syncedAt: "2026-05-15T00:00:00Z" },
    });

    it("skips videos already recorded in the watermark", async () => {
      vi.mocked(mockYouTube.getPlaylistItems).mockReturnValue(
        Effect.succeed({
          items: [videoItem("vid1")],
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

      const units = await Effect.runPromise(
        source.discover({ lastRun: completedRunWith(["vid1"]), params: {} }),
      );

      expect(units).toEqual([]);
    });

    it("discovers a new upload after a completed run while skipping older videos", async () => {
      vi.mocked(mockYouTube.getPlaylistItems).mockReturnValue(
        Effect.succeed({
          items: [videoItem("vid-new"), videoItem("vid-old")],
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
        source.discover({ lastRun: completedRunWith(["vid-old"]), params: {} }),
      );

      expect(units.map((unit) => unit.id)).toEqual(["vid-new"]);
      expect(units[0].metadata).toMatchObject({
        videos: [expect.objectContaining({ videoId: "vid-new" })],
      });
    });

    it("ignores legacy chunk ids in the watermark and discovers current videos", async () => {
      vi.mocked(mockYouTube.getPlaylistItems).mockReturnValue(
        Effect.succeed({
          items: [videoItem("vid1"), videoItem("vid2")],
          nextPageToken: null,
          totalResults: 2,
        }),
      );

      const source = makeYouTubeVodSource({
        bqIngest: mockBq,
        config: { ...config, playlistIds: ["pl1"] },
        transcript: mockTranscript,
        youtube: mockYouTube,
      });

      const units = await Effect.runPromise(
        source.discover({ lastRun: completedRunWith(["pl1:0", "pl1:25"]), params: {} }),
      );

      expect(units.map((unit) => unit.id)).toEqual(["vid1", "vid2"]);
      for (const unit of units) {
        expect(unit.metadata).toMatchObject({
          videos: [expect.objectContaining({ videoId: unit.id })],
        });
      }
    });

    it("collapses duplicate video ids across playlists to one unit", async () => {
      vi.mocked(mockYouTube.getPlaylistItems).mockReturnValue(
        Effect.succeed({
          items: [videoItem("vid1")],
          nextPageToken: null,
          totalResults: 1,
        }),
      );

      const source = makeYouTubeVodSource({
        bqIngest: mockBq,
        config: { ...config, playlistIds: ["pl-a", "pl-b"] },
        transcript: mockTranscript,
        youtube: mockYouTube,
      });

      const units = await Effect.runPromise(
        source.discover({ lastRun: null, params: {} }),
      );

      expect(units.map((unit) => unit.id)).toEqual(["vid1"]);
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

      vi.mocked(mockBq.appendItems).mockReturnValue(
        Effect.succeed({ appendedCount: 1, collapsedCount: 0 }),
      );

      const source = makeYouTubeVodSource({
        bqIngest: mockBq,
        config,
        transcript: mockTranscript,
        youtube: mockYouTube,
      });

      const result = await Effect.runPromise(
        source.work(batchUnit(VID1), { runId: "run-123", source: "youtube-vods" }),
      );

      expect(result.rowsWritten).toBe(1);

      // Verify BQ was called with correct shape
      const appendCall = vi.mocked(mockBq.appendItems).mock.calls[0];
      const row = appendCall[0][0];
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

    it("writes rows with a run-independent identity", async () => {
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

      vi.mocked(mockBq.appendItems).mockReturnValue(
        Effect.succeed({ appendedCount: 1, collapsedCount: 0 }),
      );

      const source = makeYouTubeVodSource({
        bqIngest: mockBq,
        config,
        transcript: mockTranscript,
        youtube: mockYouTube,
      });

      await Effect.runPromise(
        source.work(batchUnit(VID1), { runId: "run-123", source: "youtube-vods" }),
      );

      expect(mockBq.appendItems).toHaveBeenCalledOnce();
      const row = vi.mocked(mockBq.appendItems).mock.calls[0][0][0];
      expect(row).toMatchObject({ content_type: "vod_transcript", source: "youtube", source_item_id: "vid1" });
      expect(row.row_id).toBe("youtube:vod:vid1");
    });

    it("writes a legacy multi-video unit in ONE batched appendItems call", async () => {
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
            title: "Pokémon TCG Finals",
            videoId: "vid1",
            viewCount: 100,
          },
          {
            channelId: "UC123",
            channelTitle: "Play! Pokémon",
            commentCount: 0,
            description: "",
            durationIso: "PT6M",
            likeCount: 11,
            publishedAt: "2026-05-16T13:00:00Z",
            tags: [],
            thumbnailUrl: "",
            title: "Pokémon TCG Match",
            videoId: "vid2",
            viewCount: 200,
          },
        ]),
      );
      vi.mocked(mockTranscript.getTranscript).mockReturnValue(Effect.succeed(null));
      vi.mocked(mockBq.appendItems).mockReturnValue(
        Effect.succeed({ appendedCount: 2, collapsedCount: 0 }),
      );

      const source = makeYouTubeVodSource({
        bqIngest: mockBq,
        config,
        transcript: mockTranscript,
        youtube: mockYouTube,
      });

      const result = await Effect.runPromise(
        source.work(batchUnit(VID1, VID2), { runId: "run-batch", source: "youtube-vods" }),
      );

      expect(result.rowsWritten).toBe(2);
      // One batched API call for details, and ONE append for the chunk.
      expect(mockYouTube.getVideoDetails).toHaveBeenCalledWith(["vid1", "vid2"]);
      expect(mockBq.appendItems).toHaveBeenCalledOnce();
      const [rows] = vi.mocked(mockBq.appendItems).mock.calls[0];
      expect(rows).toHaveLength(2);
      expect(rows.map((r: { source_item_id: string }) => r.source_item_id)).toEqual(["vid1", "vid2"]);
      // row_id must stay stable across runs (ADR 0010, rule 2).
      expect(rows.map((r: { row_id: string }) => r.row_id)).toEqual([
        "youtube:vod:vid1",
        "youtube:vod:vid2",
      ]);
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
      vi.mocked(mockBq.appendItems).mockReturnValue(
        Effect.succeed({ appendedCount: 1, collapsedCount: 0 }),
      );

      const source = makeYouTubeVodSource({
        bqIngest: mockBq,
        config,
        transcript: mockTranscript,
        youtube: mockYouTube,
      });

      const result = await Effect.runPromise(
        source.work(batchUnit(VID2), { runId: "run-456", source: "youtube-vods" }),
      );

      expect(result.rowsWritten).toBe(1);
      const row = vi.mocked(mockBq.appendItems).mock.calls[0][0][0];
      const meta = row.metadata as Record<string, unknown>; // eslint-disable-line @typescript-eslint/consistent-type-assertions -- test access
      expect(meta.transcript_text).toBeNull();
    });
  });
});
