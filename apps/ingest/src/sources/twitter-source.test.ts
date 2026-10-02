import { Effect } from "effect";
import { describe, expect, it, vi } from "vitest";

import { makeTwitterSource } from "./twitter-source.js";

// --- Mock deps ---

function makeLastRun(overrides: Record<string, unknown> = {}) {
  return {
    completedAt: new Date(),
    errors: [],
    id: "run-prev",
    itemsFailed: 0,
    itemsProcessed: 1,
    source: "twitter",
    startedAt: new Date(),
    status: "completed" as const,
    ...overrides,
  };
}

function makeMockBqIngest() {
  return {
    loadItems: vi.fn().mockReturnValue(Effect.succeed({ insertedCount: 1, skippedCount: 0 })),
    mergeItems: vi.fn().mockReturnValue(Effect.succeed({ insertedCount: 0, mergedCount: 1, updatedCount: 1 })),
  };
}

function makeMockBrowserScraper() {
  return {
    scrapeMultiple: vi.fn(),
    scrapeWithContext: vi.fn(),
  };
}

// --- Fixtures ---

const MOCK_HTML = `
<div data-testid="tweet">
  <div data-testid="User-Name">
    <a role="link" href="/TordReklev">Tord Reklev</a>
    <span>@TordReklev</span>
  </div>
  <div data-testid="tweetText">Testing my new deck #PokemonTCG</div>
  <time datetime="2025-05-20T14:30:00.000Z"></time>
  <a href="/TordReklev/status/111222333">May 20</a>
  <div data-testid="reply">3</div>
  <div data-testid="retweet">7</div>
  <div data-testid="like">42</div>
</div>
<div data-testid="tweet">
  <div data-testid="User-Name">
    <a role="link" href="/LimitlessTCG">Limitless</a>
    <span>@LimitlessTCG</span>
  </div>
  <div data-testid="tweetText">Meta update available now</div>
  <time datetime="2025-05-19T10:00:00.000Z"></time>
  <a href="/LimitlessTCG/status/444555666">May 19</a>
  <div data-testid="reply">1</div>
  <div data-testid="retweet">20</div>
  <div data-testid="like">100</div>
</div>
`;

// --- Tests ---

describe("makeTwitterSource", () => {
  describe("discover", () => {
    it("returns work units from scraped tweets", async () => {
      const bqIngest = makeMockBqIngest();
      const browserScraper = makeMockBrowserScraper();
      browserScraper.scrapeWithContext.mockReturnValue(
        Effect.succeed({ html: MOCK_HTML, statusCode: 200 }),
      );

      const source = makeTwitterSource({ bqIngest, browserScraper });
      const units = await Effect.runPromise(
        source.discover({ lastRun: null, params: {} }),
      );

      expect(units).toHaveLength(2);
      expect(units[0].id).toBe("111222333");
      expect(units[1].id).toBe("444555666");
      expect(browserScraper.scrapeWithContext).toHaveBeenCalledWith(
        "twitter",
        "https://x.com/home",
      );
    });

    it("deduplicates against watermark processedIds", async () => {
      const bqIngest = makeMockBqIngest();
      const browserScraper = makeMockBrowserScraper();
      browserScraper.scrapeWithContext.mockReturnValue(
        Effect.succeed({ html: MOCK_HTML, statusCode: 200 }),
      );

      const source = makeTwitterSource({ bqIngest, browserScraper });
      const units = await Effect.runPromise(
        source.discover({
          lastRun: makeLastRun({
            watermark: { processedIds: ["111222333"], syncedAt: "2025-05-19T00:00:00Z" },
          }),
          params: {},
        }),
      );

      expect(units).toHaveLength(1);
      expect(units[0].id).toBe("444555666");
    });

    it("maps scraper errors to DiscoverError", async () => {
      const bqIngest = makeMockBqIngest();
      const browserScraper = makeMockBrowserScraper();
      browserScraper.scrapeWithContext.mockReturnValue(
        Effect.fail(new Error("Chrome crashed")),
      );

      const source = makeTwitterSource({ bqIngest, browserScraper });
      const result = await Effect.runPromise(
        source.discover({ lastRun: null, params: {} }).pipe(Effect.either),
      );

      expect(result._tag).toBe("Left");
      if (result._tag === "Left") {
        expect(String(result.left)).toContain("Failed to discover tweets");
      }
    });
  });

  describe("work", () => {
    it("writes a tweet row to BigQuery", async () => {
      const bqIngest = makeMockBqIngest();
      const browserScraper = makeMockBrowserScraper();

      const source = makeTwitterSource({ bqIngest, browserScraper });
      const result = await Effect.runPromise(
        source.work(
          {
            id: "111222333",
            metadata: {
              authorHandle: "TordReklev",
              authorName: "Tord Reklev",
              fullText: "Testing my new deck #PokemonTCG",
              hashtags: ["pokemontcg"],
              isQuote: false,
              isRetweet: false,
              likes: 42,
              mediaUrls: [],
              publishedAt: "2025-05-20T14:30:00.000Z",
              replies: 3,
              retweets: 7,
              sourceUrl: "https://x.com/TordReklev/status/111222333",
            },
          },
          { runId: "run-001", source: "twitter" },
        ),
      );

      expect(result).toEqual({ rowsWritten: 1 });
      expect(bqIngest.mergeItems).toHaveBeenCalledTimes(1);

      const rows = bqIngest.mergeItems.mock.calls[0][0];
      expect(rows).toHaveLength(1);
      expect(rows[0].source).toBe("twitter");
      expect(rows[0].content_type).toBe("tweet");
      expect(rows[0].category).toBe("community");
      expect(rows[0].title).toBe("@TordReklev: Testing my new deck #PokemonTCG");
      expect(rows[0].tags).toEqual(["pokemontcg"]);
      expect(rows[0].row_id).toBe("twitter:tweet:111222333");
    });

    it("truncates long tweet text in title", async () => {
      const bqIngest = makeMockBqIngest();
      const browserScraper = makeMockBrowserScraper();
      const longText = "A".repeat(150);

      const source = makeTwitterSource({ bqIngest, browserScraper });
      await Effect.runPromise(
        source.work(
          {
            id: "999",
            metadata: {
              authorHandle: "test",
              fullText: longText,
              publishedAt: "2025-01-01T00:00:00Z",
            },
          },
          { runId: "run-002", source: "twitter" },
        ),
      );

      const rows = bqIngest.mergeItems.mock.calls[0][0];
      expect(rows[0].title).toContain("…");
      expect(rows[0].title.length).toBeLessThan(120);
    });
  });

  describe("computeWatermark", () => {
    it("merges previous and new IDs", async () => {
      const bqIngest = makeMockBqIngest();
      const browserScraper = makeMockBrowserScraper();

      const source = makeTwitterSource({ bqIngest, browserScraper });
      const watermark = await Effect.runPromise(
        source.computeWatermark!({ params: {},
          run: makeLastRun({
            metadata: { discoveredIds: ["new1", "new2"] },
            watermark: { processedIds: ["old1"], syncedAt: "2025-01-01T00:00:00Z" },
          }),
          succeededIds: ["new1", "new2"],
        }),
      );

      expect(watermark.processedIds).toEqual(["old1", "new1", "new2"]);
      expect(watermark.syncedAt).toBeDefined();
    });

    it("caps processedIds at 1000", async () => {
      const bqIngest = makeMockBqIngest();
      const browserScraper = makeMockBrowserScraper();

      const source = makeTwitterSource({ bqIngest, browserScraper });
      const oldIds = Array.from({ length: 999 }, (_, i) => `old-${i}`);

      const watermark = await Effect.runPromise(
        source.computeWatermark!({ params: {},
          run: makeLastRun({
            metadata: { discoveredIds: ["new1", "new2"] },
            watermark: { processedIds: oldIds, syncedAt: "2025-01-01T00:00:00Z" },
          }),
          succeededIds: ["new1", "new2"],
        }),
      );

      expect(watermark.processedIds).toHaveLength(1000);
      expect(watermark.processedIds).toContain("new1");
      expect(watermark.processedIds).toContain("new2");
    });
  });

  describe("getDiscoveryMetadata", () => {
    it("returns discovered IDs from last discover call", async () => {
      const bqIngest = makeMockBqIngest();
      const browserScraper = makeMockBrowserScraper();
      browserScraper.scrapeWithContext.mockReturnValue(
        Effect.succeed({ html: MOCK_HTML, statusCode: 200 }),
      );

      const source = makeTwitterSource({ bqIngest, browserScraper });
      await Effect.runPromise(
        source.discover({ lastRun: null, params: {} }),
      );

      const metadata = source.getDiscoveryMetadata!();
      expect(metadata.discoveredIds).toEqual(["111222333", "444555666"]);
    });
  });
});
