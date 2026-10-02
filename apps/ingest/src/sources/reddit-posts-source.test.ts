import { Effect } from "effect";
import { describe, expect, it, vi } from "vitest";

import type { BrowserScraper } from "../browser-scrape.js";

import { makeRedditPostsSource } from "./reddit-posts-source.js";

// --- Mock deps ---

function makeMockBqIngest() {
  return {
    loadItems: vi.fn().mockReturnValue(Effect.succeed({ insertedCount: 1, skippedCount: 0 })),
    mergeItems: vi.fn().mockReturnValue(Effect.succeed({ insertedCount: 0, mergedCount: 1, updatedCount: 1 })),
  };
}

function makeMockBrowserScraper(): BrowserScraper {
  return {
    scrapeMultiple: vi.fn(),
    scrapeWithContext: vi.fn(),
  };
}

// --- Mock scraper (module-level mock) ---

const mockPosts = [
  {
    category: "strategy",
    createdUtc: 1716800000,
    flair: "Strategy",
    id: "abc123",
    numComments: 12,
    permalink: "/r/pkmntcg/comments/abc123/my_deck_guide/",
    publishedAt: "2024-05-27",
    score: 42,
    selftext: "Here is my detailed strategy guide for the current meta.",
    stickied: false,
    title: "My Deck Guide",
    upvoteRatio: 0.95,
    url: "https://reddit.com/r/pkmntcg/comments/abc123/my_deck_guide/",
  },
  {
    category: "news",
    createdUtc: 1716700000,
    flair: "News",
    id: "def456",
    numComments: 50,
    permalink: "/r/pkmntcg/comments/def456/big_announcement/",
    publishedAt: "2024-05-26",
    score: 100,
    selftext: "Big news about upcoming set.",
    stickied: false,
    title: "Big Announcement",
    upvoteRatio: 0.92,
    url: "https://reddit.com/r/pkmntcg/comments/def456/big_announcement/",
  },
];

vi.mock("../reddit/scraper.js", () => ({
  fetchRedditPosts: () => Effect.succeed(mockPosts),
  getPostContent: (post: { selftext: string; title: string }) => {
    const trimmed = post.selftext.trim();
    if (!trimmed || trimmed === "[removed]" || trimmed === "[deleted]") return post.title;
    return trimmed;
  },
}));

// --- Tests ---

describe("reddit-posts-source", () => {
  describe("discover", () => {
    it("returns work units for new posts", async () => {
      const bqIngest = makeMockBqIngest();
      const source = makeRedditPostsSource({ bqIngest, browserScraper: makeMockBrowserScraper() });

      const units = await Effect.runPromise(
        source.discover({ lastRun: null, params: {} }),
      );

      expect(units).toHaveLength(2);
      expect(units[0].id).toBe("abc123");
      expect(units[1].id).toBe("def456");
    });

    it("deduplicates against watermark processedIds", async () => {
      const bqIngest = makeMockBqIngest();
      const source = makeRedditPostsSource({ bqIngest, browserScraper: makeMockBrowserScraper() });

      const units = await Effect.runPromise(
        source.discover({
          lastRun: {
            completedAt: new Date(),
            errors: [],
            id: "run-prev",
            itemsFailed: 0,
            itemsProcessed: 2,
            source: "reddit-posts",
            startedAt: new Date(),
            status: "completed",
            watermark: { processedIds: ["abc123"], syncedAt: "2024-01-01" },
          },
          params: {},
        }),
      );

      expect(units).toHaveLength(1);
      expect(units[0].id).toBe("def456");
    });

    it("returns empty array when all posts already processed", async () => {
      const bqIngest = makeMockBqIngest();
      const source = makeRedditPostsSource({ bqIngest, browserScraper: makeMockBrowserScraper() });

      const units = await Effect.runPromise(
        source.discover({
          lastRun: {
            completedAt: new Date(),
            errors: [],
            id: "run-prev",
            itemsFailed: 0,
            itemsProcessed: 2,
            source: "reddit-posts",
            startedAt: new Date(),
            status: "completed",
            watermark: { processedIds: ["abc123", "def456"], syncedAt: "2024-01-01" },
          },
          params: {},
        }),
      );

      expect(units).toHaveLength(0);
    });
  });

  describe("work", () => {
    it("writes correct BQ row with full metadata", async () => {
      const bqIngest = makeMockBqIngest();
      const source = makeRedditPostsSource({ bqIngest, browserScraper: makeMockBrowserScraper() });

      const unit = {
        id: "abc123",
        metadata: {
          category: "strategy",
          flair: "Strategy",
          numComments: 12,
          publishedAt: "2024-05-27",
          score: 42,
          selftext: "Here is my detailed strategy guide for the current meta.",
          title: "My Deck Guide",
          upvoteRatio: 0.95,
          url: "https://reddit.com/r/pkmntcg/comments/abc123/my_deck_guide/",
        },
      };

      const result = await Effect.runPromise(
        source.work(unit, { runId: "run-001", source: "reddit-posts" }),
      );

      expect(result).toEqual({ rowsWritten: 1 });
      expect(bqIngest.mergeItems).toHaveBeenCalledOnce();

      const [rows, mergeKeys] = bqIngest.mergeItems.mock.calls[0];
      expect(mergeKeys).toEqual(["source_item_id", "source", "content_type"]);
      expect(rows[0].source).toBe("reddit");
      expect(rows[0].content_type).toBe("post");
      expect(rows[0].title).toBe("My Deck Guide");
      expect(rows[0].category).toBe("strategy");
      expect(rows[0].source_item_id).toBe("abc123");
      expect(rows[0].row_id).toBe("reddit:post:abc123");
      expect(rows[0].tags).toEqual(["Strategy"]);
      expect(rows[0].metadata).toMatchObject({
        flair: "Strategy",
        num_comments: 12,
        score: 42,
        source_url: "https://reddit.com/r/pkmntcg/comments/abc123/my_deck_guide/",
        upvote_ratio: 0.95,
      });
    });

    it("handles empty selftext (uses title as content)", async () => {
      const bqIngest = makeMockBqIngest();
      const source = makeRedditPostsSource({ bqIngest, browserScraper: makeMockBrowserScraper() });

      const unit = {
        id: "xyz789",
        metadata: {
          category: "community",
          flair: null,
          numComments: 2,
          publishedAt: "2024-05-25",
          score: 15,
          selftext: "",
          title: "Link Post Title",
          upvoteRatio: 0.8,
          url: "https://reddit.com/r/pkmntcg/comments/xyz789/link_post/",
        },
      };

      await Effect.runPromise(source.work(unit, { runId: "run-002", source: "reddit-posts" }));

      const [rows] = bqIngest.mergeItems.mock.calls[0];
      expect(rows[0].metadata.selftext).toBe("Link Post Title");
      expect(rows[0].tags).toEqual([]);
    });
  });

  describe("computeWatermark", () => {
    it("appends new IDs to existing watermark", async () => {
      const bqIngest = makeMockBqIngest();
      const source = makeRedditPostsSource({ bqIngest, browserScraper: makeMockBrowserScraper() });

      // Trigger discover first to populate lastDiscoveredIds
      await Effect.runPromise(source.discover({ lastRun: null, params: {} }));

      const watermark = await Effect.runPromise(
        source.computeWatermark!({
          params: {},
          run: {
            completedAt: new Date(),
            errors: [],
            id: "run-1",
            itemsFailed: 0,
            itemsProcessed: 2,
            metadata: source.getDiscoveryMetadata?.() ?? {},
            source: "reddit-posts",
            startedAt: new Date(),
            status: "completed",
            watermark: { processedIds: ["old1"], syncedAt: "2024-01-01" },
          },
          succeededIds: ["abc123", "def456"],
        }),
      );

      expect(watermark.processedIds).toContain("old1");
      expect(watermark.processedIds).toContain("abc123");
      expect(watermark.processedIds).toContain("def456");
    });
  });
});
