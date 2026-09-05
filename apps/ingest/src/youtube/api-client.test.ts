import { Effect } from "effect";
import { describe, expect, it, vi } from "vitest";

import { makeYouTubeApiClient } from "./api-client.js";

const API_KEY = "test-api-key";

describe("YouTubeApiClient", () => {
  describe("getPlaylistItems", () => {
    it("returns parsed playlist items", async () => {
      const mockResponse = {
        items: [
          {
            snippet: {
              channelId: "UCtest",
              channelTitle: "Test Channel",
              description: "A video",
              publishedAt: "2026-06-01T00:00:00Z",
              resourceId: { videoId: "vid123" },
              thumbnails: { medium: { url: "https://img.youtube.com/vi/vid123/mqdefault.jpg" } },
              title: "Player A vs Player B - Pokémon TCG Finals | 2026 Worlds",
            },
          },
        ],
        nextPageToken: "NEXT_TOKEN",
        pageInfo: { totalResults: 100 },
      };

      const fetchFn = vi.fn().mockResolvedValue({
        json: () => Promise.resolve(mockResponse),
        ok: true,
      });
      vi.stubGlobal("fetch", fetchFn);

      const client = makeYouTubeApiClient(API_KEY);
      const result = await Effect.runPromise(client.getPlaylistItems("PLtest123"));

      expect(result.items).toHaveLength(1);
      expect(result.items[0].videoId).toBe("vid123");
      expect(result.items[0].title).toContain("Player A vs Player B");
      expect(result.nextPageToken).toBe("NEXT_TOKEN");
      expect(result.totalResults).toBe(100);

      // Verify API key was included
      const fetchCall = fetchFn.mock.calls[0][0];
      expect(fetchCall).toContain("key=test-api-key");
      expect(fetchCall).toContain("playlistId=PLtest123");

      vi.unstubAllGlobals();
    });

    it("passes pageToken when provided", async () => {
      const fetchFn = vi.fn().mockResolvedValue({
        json: () => Promise.resolve({ items: [], pageInfo: { totalResults: 0 } }),
        ok: true,
      });
      vi.stubGlobal("fetch", fetchFn);

      const client = makeYouTubeApiClient(API_KEY);
      await Effect.runPromise(client.getPlaylistItems("PLtest", "PAGE2"));

      const fetchCall = fetchFn.mock.calls[0][0];
      expect(fetchCall).toContain("pageToken=PAGE2");

      vi.unstubAllGlobals();
    });

    it("returns YouTubeApiError on HTTP failure", async () => {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
        ok: false,
        status: 403,
        text: () => Promise.resolve("Quota exceeded"),
      }));

      const client = makeYouTubeApiClient(API_KEY);
      const exit = await Effect.runPromiseExit(client.getPlaylistItems("PLtest"));

      expect(exit._tag).toBe("Failure");
      vi.unstubAllGlobals();
    });
  });

  describe("searchVideos", () => {
    it("returns parsed search results", async () => {
      const mockResponse = {
        items: [
          {
            id: { videoId: "search-vid-1" },
            snippet: {
              channelId: "UCcreator",
              channelTitle: "Creator Channel",
              description: "Deck profile",
              publishedAt: "2026-06-10T12:00:00Z",
              thumbnails: { medium: { url: "https://img.youtube.com/thumb.jpg" } },
              title: "Best Charizard Deck Profile 2026",
            },
          },
        ],
        pageInfo: { totalResults: 50 },
      };

      const fetchFn = vi.fn().mockResolvedValue({
        json: () => Promise.resolve(mockResponse),
        ok: true,
      });
      vi.stubGlobal("fetch", fetchFn);

      const client = makeYouTubeApiClient(API_KEY);
      const result = await Effect.runPromise(
        client.searchVideos("pokemon tcg competitive", { publishedAfter: "2026-06-01T00:00:00Z" }),
      );

      expect(result.items).toHaveLength(1);
      expect(result.items[0].videoId).toBe("search-vid-1");
      expect(result.items[0].title).toContain("Charizard");

      const fetchCall = fetchFn.mock.calls[0][0];
      expect(fetchCall).toContain("q=pokemon+tcg+competitive");
      expect(fetchCall).toContain("publishedAfter=");

      vi.unstubAllGlobals();
    });
  });

  describe("getVideoDetails", () => {
    it("returns video details with stats", async () => {
      const mockResponse = {
        items: [
          {
            contentDetails: { duration: "PT15M30S" },
            id: "vid-detail-1",
            snippet: {
              channelId: "UCtest",
              channelTitle: "Play Pokemon",
              description: "Match description",
              publishedAt: "2026-06-01T00:00:00Z",
              tags: ["pokemon", "tcg"],
              thumbnails: { medium: { url: "https://img.youtube.com/thumb.jpg" } },
              title: "Finals Match",
            },
            statistics: { commentCount: "50", likeCount: "1000", viewCount: "50000" },
          },
        ],
      };

      vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
        json: () => Promise.resolve(mockResponse),
        ok: true,
      }));

      const client = makeYouTubeApiClient(API_KEY);
      const result = await Effect.runPromise(client.getVideoDetails(["vid-detail-1"]));

      expect(result).toHaveLength(1);
      expect(result[0].videoId).toBe("vid-detail-1");
      expect(result[0].viewCount).toBe(50000);
      expect(result[0].likeCount).toBe(1000);
      expect(result[0].commentCount).toBe(50);
      expect(result[0].durationIso).toBe("PT15M30S");
      expect(result[0].tags).toEqual(["pokemon", "tcg"]);

      vi.unstubAllGlobals();
    });

    it("returns empty array for empty input", async () => {
      const client = makeYouTubeApiClient(API_KEY);
      const result = await Effect.runPromise(client.getVideoDetails([]));
      expect(result).toEqual([]);
    });
  });

  describe("getChannelUploadsPlaylistByHandle", () => {
    it("returns the uploads playlist id for a channel handle", async () => {
      const fetchFn = vi.fn().mockResolvedValue({
        json: () => Promise.resolve({
          items: [
            {
              contentDetails: {
                relatedPlaylists: { uploads: "UUazul" },
              },
            },
          ],
        }),
        ok: true,
      });
      vi.stubGlobal("fetch", fetchFn);

      const client = makeYouTubeApiClient(API_KEY);
      const result = await Effect.runPromise(
        client.getChannelUploadsPlaylistByHandle("@AzulGG"),
      );

      expect(result).toBe("UUazul");

      const fetchCall = fetchFn.mock.calls[0][0];
      expect(fetchCall).toContain("forHandle=%40AzulGG");
      expect(fetchCall).toContain("part=contentDetails");

      vi.unstubAllGlobals();
    });

    it("fails when the channel has no uploads playlist", async () => {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
        json: () => Promise.resolve({ items: [] }),
        ok: true,
      }));

      const client = makeYouTubeApiClient(API_KEY);
      const exit = await Effect.runPromiseExit(
        client.getChannelUploadsPlaylistByHandle("@Nobody"),
      );

      expect(exit._tag).toBe("Failure");
      vi.unstubAllGlobals();
    });

    it("fails on HTTP error", async () => {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
        ok: false,
        status: 403,
        text: () => Promise.resolve("Quota exceeded"),
      }));

      const client = makeYouTubeApiClient(API_KEY);
      const exit = await Effect.runPromiseExit(
        client.getChannelUploadsPlaylistByHandle("@AzulGG"),
      );

      expect(exit._tag).toBe("Failure");
      vi.unstubAllGlobals();
    });
  });
});
