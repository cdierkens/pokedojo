import { Effect } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { BigQueryIngest } from "../bigquery/ingest.js";

import { type TranscriptService, type YouTubeApiClient, YouTubeApiError } from "../youtube/index.js";
import { makeYouTubeCreatorsSource } from "./youtube-creators-source.js";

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
  channels: [
    { handle: "@AzulGG", title: "AzulGG" },
    { handle: "@OmniPoke", title: "OmniPoke" },
  ],
};

describe("youtube-creators-source", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("discover", () => {
    it("resolves each channel's uploads playlist and returns uploads", async () => {
      vi.mocked(mockYouTube.getChannelUploadsPlaylistByHandle)
        .mockReturnValueOnce(Effect.succeed("UUazul"))
        .mockReturnValueOnce(Effect.succeed("UUomni"));

      vi.mocked(mockYouTube.getPlaylistItems)
        .mockReturnValueOnce(
          Effect.succeed({
            items: [{
              channelId: "UCAzul",
              channelTitle: "AzulGG",
              description: "",
              publishedAt: "2026-09-01T12:00:00Z",
              thumbnailUrl: "https://img.youtube.com/t1.jpg",
              title: "PTCGL League Cup Run",
              videoId: "azul1",
            }],
            nextPageToken: null,
            totalResults: 1,
          }),
        )
        .mockReturnValueOnce(
          Effect.succeed({
            items: [{
              channelId: "UCOmni",
              channelTitle: "OmniPoke",
              description: "",
              publishedAt: "2026-09-02T12:00:00Z",
              thumbnailUrl: "https://img.youtube.com/t2.jpg",
              title: "Top 10 Decks from Chaos Rising",
              videoId: "omni1",
            }],
            nextPageToken: null,
            totalResults: 1,
          }),
        );

      const source = makeYouTubeCreatorsSource({
        bqIngest: mockBq,
        config,
        transcript: mockTranscript,
        youtube: mockYouTube,
      });

      const units = await Effect.runPromise(source.discover({ lastRun: null, params: {} }));

      expect(vi.mocked(mockYouTube.getChannelUploadsPlaylistByHandle)).toHaveBeenCalledTimes(2);
      expect(vi.mocked(mockYouTube.getChannelUploadsPlaylistByHandle)).toHaveBeenCalledWith("@AzulGG");
      expect(vi.mocked(mockYouTube.getChannelUploadsPlaylistByHandle)).toHaveBeenCalledWith("@OmniPoke");
      expect(units.map((u) => u.id)).toEqual(["azul1", "omni1"]);
    });

    it("deduplicates the same video across channels", async () => {
      vi.mocked(mockYouTube.getChannelUploadsPlaylistByHandle).mockReturnValue(Effect.succeed("UUazul"));
      vi.mocked(mockYouTube.getPlaylistItems).mockReturnValue(
        Effect.succeed({
          items: [{
            channelId: "UCAzul",
            channelTitle: "AzulGG",
            description: "",
            publishedAt: "2026-09-01T12:00:00Z",
            thumbnailUrl: "",
            title: "Collab Video",
            videoId: "dup1",
          }],
          nextPageToken: null,
          totalResults: 1,
        }),
      );

      const source = makeYouTubeCreatorsSource({
        bqIngest: mockBq,
        config,
        transcript: mockTranscript,
        youtube: mockYouTube,
      });

      const units = await Effect.runPromise(source.discover({ lastRun: null, params: {} }));
      expect(units).toHaveLength(1);
    });

    it("paginates uploads and stops at the maxPagesPerChannel cap", async () => {
      vi.mocked(mockYouTube.getChannelUploadsPlaylistByHandle).mockReturnValue(Effect.succeed("UUazul"));

      const mkPage = (videoId: string, token: null | string) => ({
        items: [{
          channelId: "UCAzul",
          channelTitle: "AzulGG",
          description: "",
          publishedAt: "2026-09-01T12:00:00Z",
          thumbnailUrl: "",
          title: `Video ${videoId}`,
          videoId,
        }],
        nextPageToken: token,
        totalResults: 50,
      });

      vi.mocked(mockYouTube.getPlaylistItems)
        .mockReturnValueOnce(Effect.succeed(mkPage("v1", "TOKEN1")))
        .mockReturnValueOnce(Effect.succeed(mkPage("v2", "TOKEN2")))
        .mockReturnValueOnce(Effect.succeed(mkPage("v3", "TOKEN3")))
        .mockReturnValue(Effect.succeed(mkPage("v4", null)));

      const source = makeYouTubeCreatorsSource({
        bqIngest: mockBq,
        config: {
          channels: [{ handle: "@AzulGG", title: "AzulGG" }],
        },
        transcript: mockTranscript,
        youtube: mockYouTube,
      });

      const units = await Effect.runPromise(source.discover({ lastRun: null, params: {} }));

      // Default cap is 3 pages: 3 playlist fetches, tokens stop the loop at page 3
      expect(vi.mocked(mockYouTube.getPlaylistItems)).toHaveBeenCalledTimes(3);
      expect(units.map((u) => u.id)).toEqual(["v1", "v2", "v3"]);
    });

    it("skips a channel whose uploads playlist cannot be resolved", async () => {
      vi.mocked(mockYouTube.getChannelUploadsPlaylistByHandle)
        .mockReturnValueOnce(Effect.succeed("UUazul"))
        .mockReturnValueOnce(
          Effect.fail(new YouTubeApiError("No uploads playlist found for channel @Bad")),
        );

      vi.mocked(mockYouTube.getPlaylistItems).mockReturnValue(
        Effect.succeed({
          items: [{
            channelId: "UCAzul",
            channelTitle: "AzulGG",
            description: "",
            publishedAt: "2026-09-01T12:00:00Z",
            thumbnailUrl: "",
            title: "PTCGL League Cup Run",
            videoId: "azul1",
          }],
          nextPageToken: null,
          totalResults: 1,
        }),
      );

      const source = makeYouTubeCreatorsSource({
        bqIngest: mockBq,
        config: {
          channels: [
            { handle: "@AzulGG", title: "AzulGG" },
            { handle: "@Bad", title: "Bad Channel" },
          ],
        },
        transcript: mockTranscript,
        youtube: mockYouTube,
      });

      const units = await Effect.runPromise(source.discover({ lastRun: null, params: {} }));

      // A failing channel is skipped with a warning; the good channel still contributes
      expect(units.map((u) => u.id)).toEqual(["azul1"]);
    });
  });

  describe("computeWatermark", () => {
    it("retains the observed 1,603-id discovery union beyond the default 1,000-id cap", async () => {
      const source = makeYouTubeCreatorsSource({
        bqIngest: mockBq,
        config,
        transcript: mockTranscript,
        youtube: mockYouTube,
      });
      const previousIds = Array.from({ length: 971 }, (_, i) => `prev-${String(i)}`);
      const newIds = Array.from({ length: 632 }, (_, i) => `new-${String(i)}`);
      const result = await Effect.runPromise(
        source.computeWatermark!({
          params: {},
          previousWatermark: {
            processedIds: previousIds,
            syncedAt: "2026-12-20T12:00:00.000Z",
          },
          run: {
            completedAt: new Date("2026-12-21T12:00:00.000Z"),
            errors: [],
            id: "run-2",
            itemsFailed: 0,
            itemsProcessed: 632,
            source: "youtube-creators",
            startedAt: new Date("2026-12-21T12:00:00.000Z"),
            status: "completed",
          },
          succeededIds: newIds,
        }),
      );

      expect(result.processedIds).toHaveLength(1603);
      const processedIds = Array.isArray(result.processedIds) ? result.processedIds : [];
      expect(processedIds[0]).toBe("prev-0");
      expect(processedIds[1602]).toBe("new-631");
    });
  });

  describe("work", () => {
    it("fetches details + transcript and writes a community_video row", async () => {
      vi.mocked(mockYouTube.getVideoDetails).mockReturnValue(
        Effect.succeed([{
          channelId: "UCAzul",
          channelTitle: "AzulGG",
          commentCount: 10,
          description: "",
          durationIso: "PT12M45S",
          likeCount: 400,
          publishedAt: "2026-09-01T12:00:00Z",
          tags: ["pokemon", "tcg"],
          thumbnailUrl: "https://img.youtube.com/t1.jpg",
          title: "PTCGL League Cup Run",
          videoId: "azul1",
          viewCount: 30000,
        }]),
      );
      vi.mocked(mockTranscript.getTranscript).mockReturnValue(Effect.succeed([
        { duration: 3000, lang: "en", offset: 0, text: "Turn one," },
        { duration: 2000, lang: "en", offset: 3000, text: "I draw into..." },
      ]));
      vi.mocked(mockBq.appendItems).mockReturnValue(Effect.succeed({ appendedCount: 1, collapsedCount: 0 }));

      const source = makeYouTubeCreatorsSource({
        bqIngest: mockBq,
        config,
        transcript: mockTranscript,
        youtube: mockYouTube,
      });

      const result = await Effect.runPromise(
        source.work(
          {
            id: "azul1",
            metadata: {
              channelId: "UCAzul",
              channelTitle: "AzulGG",
              publishedAt: "2026-09-01T12:00:00Z",
              title: "PTCGL League Cup Run",
            },
          },
          { runId: "run-42", source: "youtube-creators" },
        ),
      );

      expect(result.rowsWritten).toBe(1);

      const row = vi.mocked(mockBq.appendItems).mock.calls[0][0][0];
      expect(row.content_type).toBe("community_video");
      expect(row.source).toBe("youtube");
      expect(row.category).toBe("video");
      expect(row.row_id).toBe("youtube:creator:azul1");
      expect(row.tags).toEqual(["azulgg"]);

      const meta = row.metadata as Record<string, unknown>; // eslint-disable-line @typescript-eslint/consistent-type-assertions -- test access
      expect(meta.transcript_text).toBe("Turn one, I draw into...");
      expect(meta.transcript_entries).toEqual([
        { duration: 3000, lang: "en", offset: 0, text: "Turn one," },
        { duration: 2000, lang: "en", offset: 3000, text: "I draw into..." },
      ]);
      expect(meta.duration_seconds).toBe(765);
    });

    it("skips off-topic videos without writing", async () => {
      vi.mocked(mockYouTube.getVideoDetails).mockReturnValue(
        Effect.succeed([{
          channelId: "UCAzul",
          channelTitle: "AzulGG",
          commentCount: 0,
          description: "",
          durationIso: "PT10M",
          likeCount: 0,
          publishedAt: "2026-09-01T12:00:00Z",
          tags: [],
          thumbnailUrl: "",
          title: "Pokémon Pocket Meta Tier List",
          videoId: "off1",
          viewCount: 0,
        }]),
      );

      const source = makeYouTubeCreatorsSource({
        bqIngest: mockBq,
        config,
        transcript: mockTranscript,
        youtube: mockYouTube,
      });

      const result = await Effect.runPromise(
        source.work({ id: "off1" }, { runId: "run-43", source: "youtube-creators" }),
      );

      expect(result.rowsWritten).toBe(0);
      expect(vi.mocked(mockBq.appendItems)).not.toHaveBeenCalled();
    });
  });
});
