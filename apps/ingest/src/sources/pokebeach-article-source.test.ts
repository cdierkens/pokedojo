import { Effect } from "effect";
import { describe, expect, it, vi } from "vitest";

import type { BigQueryIngest } from "../bigquery/ingest.js";
import type { BrowserScraper } from "../browser-scrape.js";

import { makePokeBeachArticleSource } from "./pokebeach-article-source.js";

// --- Mocks ---

const mockBqIngest: BigQueryIngest = {
  loadItems: vi.fn(() => Effect.succeed({ insertedCount: 1, skippedCount: 0 })),
  mergeItems: vi.fn(() => Effect.succeed({ insertedCount: 1, mergedCount: 1, updatedCount: 0 })),
};

const mockBrowserScraper: BrowserScraper = {
  scrapeMultiple: vi.fn(() => Effect.succeed([])),
  scrapeWithContext: vi.fn(() =>
    Effect.succeed({
      html: `
        <html><body>
          <article>
            <div class="author">WaterPokemonMaster</div>
            <p>This is a full article about the competitive Pokemon TCG meta game.
            It covers multiple deck archetypes and their matchups in the current format.
            Strategy analysis and tournament preparation tips included.</p>
          </article>
        </body></html>
      `,
      statusCode: 200,
      url: "https://www.pokebeach.com/2026/05/test-article",
    }),
  ),
};

// Mock the discoverArticles fetch
vi.mock("../pokebeach/scraper.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../pokebeach/scraper.js")>();
  return {
    ...original,
    discoverArticles: vi.fn(() =>
      Promise.resolve({
        articles: [
          {
            category: "strategy",
            publishedAt: "2026-05-01",
            slug: "best-decks-for-format",
            title: "Best Decks for the Current Format — Strategy Guide",
            url: "https://www.pokebeach.com/2026/05/best-decks-for-format",
          },
          {
            category: "set-reveal",
            publishedAt: "2026-05-01",
            slug: "new-cards-revealed",
            title: "New Cards Revealed from Upcoming Set",
            url: "https://www.pokebeach.com/2026/05/new-cards-revealed",
          },
        ],
        statusCode: 200,
      }),
    ),
  };
});

// --- Tests ---

describe("makePokeBeachArticleSource", () => {
  const source = makePokeBeachArticleSource({
    bqIngest: mockBqIngest,
    browserScraper: mockBrowserScraper,
  });

  it("has correct name", () => {
    expect(source.name).toBe("pokebeach-articles");
  });

  describe("discover", () => {
    it("returns work units for new articles", async () => {
      const units = await Effect.runPromise(
        source.discover({ lastRun: null, params: {} }),
      );

      expect(units).toHaveLength(2);
      expect(units[0].id).toBe("best-decks-for-format");
      expect(units[0].metadata).toEqual({
        category: "strategy",
        publishedAt: "2026-05-01",
        title: "Best Decks for the Current Format — Strategy Guide",
        url: "https://www.pokebeach.com/2026/05/best-decks-for-format",
      });
    });

    it("skips already-processed slugs from watermark", async () => {
      const units = await Effect.runPromise(
        source.discover({
          lastRun: {
            completedAt: new Date(),
            errors: [],
            id: "prev-run",
            itemsFailed: 0,
            itemsProcessed: 0,
            source: "pokebeach-articles",
            startedAt: new Date(),
            status: "completed",
            watermark: { processedIds: ["best-decks-for-format"], syncedAt: "" },
          },
          params: {},
        }),
      );

      expect(units).toHaveLength(1);
      expect(units[0].id).toBe("new-cards-revealed");
    });
  });

  describe("work", () => {
    it("scrapes article and writes to BigQuery", async () => {
      const unit = {
        id: "test-article",
        metadata: {
          category: "strategy",
          publishedAt: "2026-05-01",
          title: "Test Article Title",
          url: "https://www.pokebeach.com/2026/05/test-article",
        },
      };

      const result = await Effect.runPromise(
        source.work(unit, { runId: "run-123", source: "pokebeach-articles" }),
      );

      expect(result).toEqual({ rowsWritten: 1 });
      expect(mockBrowserScraper.scrapeWithContext).toHaveBeenCalledWith(
        "pokebeach",
        "https://www.pokebeach.com/2026/05/test-article",
      );
      expect(mockBqIngest.mergeItems).toHaveBeenCalledWith(
        expect.arrayContaining([
          expect.objectContaining({
            category: "strategy",
            content_type: "article",
            source: "pokebeach",
            source_item_id: "test-article",
            title: "Test Article Title",
          }),
        ]),
        ["source_item_id", "source", "content_type"],
      );
    });
  });

  describe("computeWatermark", () => {
    it("merges processed slugs from previous watermark", async () => {
      // First trigger discovery to populate lastDiscoveredSlugs
      await Effect.runPromise(
        source.discover({ lastRun: null, params: {} }),
      );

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
            source: "pokebeach-articles",
            startedAt: new Date(),
            status: "completed",
            succeededIds: ["best-decks-for-format", "new-cards-revealed"],
            watermark: { processedIds: ["old-slug"], syncedAt: "2026-01-01" },
          },
        }),
      );

      expect(watermark).toEqual(expect.objectContaining({
        processedIds: expect.arrayContaining(["old-slug", "best-decks-for-format", "new-cards-revealed"]),
      }));
    });
  });
});
