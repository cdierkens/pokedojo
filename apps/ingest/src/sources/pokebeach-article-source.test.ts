import { DiscoverError } from "@pokedojo/ingest-framework";
import { Effect } from "effect";
import { describe, expect, it, vi } from "vitest";

import type { BigQueryIngest } from "../bigquery/ingest.js";
import type { BrowserScraper } from "../browser-scrape.js";

import { makePokeBeachArticleSource } from "./pokebeach-article-source.js";

// --- Mocks ---

const mockBqIngest: BigQueryIngest = {
  appendItems: vi.fn(() => Effect.succeed({ appendedCount: 1, collapsedCount: 0 })),
};

const HOMEPAGE_HTML = `
  <html><body>
    <a href="https://www.pokebeach.com/2026/05/best-decks-for-format">Best Decks for the Current Format — Strategy Guide</a>
    <a href="https://www.pokebeach.com/2026/05/new-cards-revealed">New Cards Revealed from Upcoming Set</a>
  </body></html>
`;

const DATED_HOMEPAGE_HTML = `
  <html><body>
    <article>
      <h2><a href="https://www.pokebeach.com/2026/05/best-decks-for-format" rel="bookmark">Best Decks for the Current Format — Strategy Guide</a></h2>
      <ul class="entry-meta"><li><a href="https://www.pokebeach.com/2026/05/best-decks-for-format" rel="bookmark">May 16, 2026 at 6:00 PM</a></li></ul>
    </article>
    <article>
      <h2><a href="https://www.pokebeach.com/2026/05/new-cards-revealed" rel="bookmark">New Cards Revealed from Upcoming Set</a></h2>
      <ul class="entry-meta"><li><a href="https://www.pokebeach.com/2026/05/new-cards-revealed" rel="bookmark">May 21, 2026 at 9:30 AM</a></li></ul>
    </article>
  </body></html>
`;

const ARTICLE_HTML = `
  <html>
  <head>
    <meta property="article:published_time" content="2026-05-16T18:00:42+00:00">
  </head>
  <body>
    <article>
      <div class="author">WaterPokemonMaster</div>
      <p>This is a full article about the competitive Pokemon TCG meta game.
      It covers multiple deck archetypes and their matchups in the current format.
      Strategy analysis and tournament preparation tips included.</p>
    </article>
  </body></html>
`;

const ARTICLE_HTML_WITHOUT_DATE = `
  <html><body>
    <article>
      <div class="author">WaterPokemonMaster</div>
      <p>This is a full article about the competitive Pokemon TCG meta game.
      It covers multiple deck archetypes and their matchups in the current format.
      Strategy analysis and tournament preparation tips included.</p>
    </article>
  </body></html>
`;

const mockBrowserScraper: BrowserScraper = {
  scrapeMultiple: vi.fn(() => Effect.succeed([])),
  scrapeWithContext: vi.fn((_site: string, url: string) =>
    Effect.succeed({
      html: url === "https://www.pokebeach.com/" ? HOMEPAGE_HTML : ARTICLE_HTML,
      statusCode: 200,
      url,
    }),
  ),
};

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
    it("returns work units for new articles without inventing a missing date", async () => {
      const units = await Effect.runPromise(
        source.discover({ lastRun: null, params: {} }),
      );

      expect(units).toHaveLength(2);
      expect(units[0].id).toBe("best-decks-for-format");
      expect(units[0].metadata).toStrictEqual({
        category: "strategy",
        title: "Best Decks for the Current Format — Strategy Guide",
        url: "https://www.pokebeach.com/2026/05/best-decks-for-format",
      });
    });

    it("uses the real publication day from the listing when present", async () => {
      const datedScraper: BrowserScraper = {
        scrapeMultiple: vi.fn(() => Effect.succeed([])),
        scrapeWithContext: vi.fn(() =>
          Effect.succeed({ html: DATED_HOMEPAGE_HTML, statusCode: 200, url: "https://www.pokebeach.com/" }),
        ),
      };
      const datedSource = makePokeBeachArticleSource({
        bqIngest: mockBqIngest,
        browserScraper: datedScraper,
      });

      const units = await Effect.runPromise(
        datedSource.discover({ lastRun: null, params: {} }),
      );

      expect(units.map((u) => u.metadata?.publishedAt)).toEqual([
        "2026-05-16",
        "2026-05-21",
      ]);
    });

    it("discovers via the browser scraper (WAF blocks plain fetch)", async () => {
      const units = await Effect.runPromise(
        source.discover({ lastRun: null, params: {} }),
      );

      expect(mockBrowserScraper.scrapeWithContext).toHaveBeenCalledWith(
        "pokebeach",
        "https://www.pokebeach.com/",
      );
      expect(units).toHaveLength(2);
    });

    it("fails with DiscoverError on non-200 homepage response", async () => {
      const blockedScraper: BrowserScraper = {
        scrapeMultiple: vi.fn(() => Effect.succeed([])),
        scrapeWithContext: vi.fn(() =>
          Effect.succeed({ html: "", statusCode: 403, url: "https://www.pokebeach.com/" }),
        ),
      };
      const blockedSource = makePokeBeachArticleSource({
        bqIngest: mockBqIngest,
        browserScraper: blockedScraper,
      });

      const result = await Effect.runPromise(
        Effect.either(blockedSource.discover({ lastRun: null, params: {} })),
      );

      expect(result._tag).toBe("Left");
      if (result._tag === "Left") {
        expect(result.left).toBeInstanceOf(DiscoverError);
        expect(result.left.message).toContain("403");
      }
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
    it("scrapes article and writes the page publication timestamp to BigQuery", async () => {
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
      expect(mockBqIngest.appendItems).toHaveBeenCalledWith(
        expect.arrayContaining([
          expect.objectContaining({
            category: "strategy",
            content_type: "article",
            published_at: "2026-05-16T18:00:42.000Z",
            source: "pokebeach",
            source_item_id: "test-article",
            title: "Test Article Title",
          }),
        ]),
      );
    });

    it("falls back to the discovered date when article page metadata is missing", async () => {
      const fallbackBqIngest: BigQueryIngest = {
        appendItems: vi.fn(() => Effect.succeed({ appendedCount: 1, collapsedCount: 0 })),
      };
      const fallbackScraper: BrowserScraper = {
        scrapeMultiple: vi.fn(() => Effect.succeed([])),
        scrapeWithContext: vi.fn((_site: string, url: string) =>
          Effect.succeed({ html: ARTICLE_HTML_WITHOUT_DATE, statusCode: 200, url }),
        ),
      };
      const fallbackSource = makePokeBeachArticleSource({
        bqIngest: fallbackBqIngest,
        browserScraper: fallbackScraper,
      });

      await Effect.runPromise(
        fallbackSource.work(
          {
            id: "test-article",
            metadata: {
              category: "strategy",
              publishedAt: "2026-05-01",
              title: "Test Article Title",
              url: "https://www.pokebeach.com/2026/05/test-article",
            },
          },
          { runId: "run-123", source: "pokebeach-articles" },
        ),
      );

      expect(fallbackBqIngest.appendItems).toHaveBeenCalledWith(
        expect.arrayContaining([
          expect.objectContaining({
            published_at: "2026-05-01T00:00:00.000Z",
            source_item_id: "test-article",
          }),
        ]),
      );
    });

    it("writes null published_at when neither page nor discovery has a date", async () => {
      const fallbackBqIngest: BigQueryIngest = {
        appendItems: vi.fn(() => Effect.succeed({ appendedCount: 1, collapsedCount: 0 })),
      };
      const fallbackScraper: BrowserScraper = {
        scrapeMultiple: vi.fn(() => Effect.succeed([])),
        scrapeWithContext: vi.fn((_site: string, url: string) =>
          Effect.succeed({ html: ARTICLE_HTML_WITHOUT_DATE, statusCode: 200, url }),
        ),
      };
      const fallbackSource = makePokeBeachArticleSource({
        bqIngest: fallbackBqIngest,
        browserScraper: fallbackScraper,
      });

      await Effect.runPromise(
        fallbackSource.work(
          {
            id: "test-article",
            metadata: {
              category: "strategy",
              title: "Test Article Title",
              url: "https://www.pokebeach.com/2026/05/test-article",
            },
          },
          { runId: "run-123", source: "pokebeach-articles" },
        ),
      );

      expect(fallbackBqIngest.appendItems).toHaveBeenCalledWith(
        expect.arrayContaining([
          expect.objectContaining({
            published_at: null,
            source_item_id: "test-article",
          }),
        ]),
      );
    });

    it("writes null published_at when discovery metadata is malformed", async () => {
      const fallbackBqIngest: BigQueryIngest = {
        appendItems: vi.fn(() => Effect.succeed({ appendedCount: 1, collapsedCount: 0 })),
      };
      const fallbackScraper: BrowserScraper = {
        scrapeMultiple: vi.fn(() => Effect.succeed([])),
        scrapeWithContext: vi.fn((_site: string, url: string) =>
          Effect.succeed({ html: ARTICLE_HTML_WITHOUT_DATE, statusCode: 200, url }),
        ),
      };
      const fallbackSource = makePokeBeachArticleSource({
        bqIngest: fallbackBqIngest,
        browserScraper: fallbackScraper,
      });

      await Effect.runPromise(
        fallbackSource.work(
          {
            id: "test-article",
            metadata: {
              category: "strategy",
              publishedAt: "not-a-date",
              title: "Test Article Title",
              url: "https://www.pokebeach.com/2026/05/test-article",
            },
          },
          { runId: "run-123", source: "pokebeach-articles" },
        ),
      );

      expect(fallbackBqIngest.appendItems).toHaveBeenCalledWith(
        expect.arrayContaining([
          expect.objectContaining({
            published_at: null,
            source_item_id: "test-article",
          }),
        ]),
      );
    });

    it("writes null published_at when discovery metadata has an impossible calendar date", async () => {
      const fallbackBqIngest: BigQueryIngest = {
        appendItems: vi.fn(() => Effect.succeed({ appendedCount: 1, collapsedCount: 0 })),
      };
      const fallbackScraper: BrowserScraper = {
        scrapeMultiple: vi.fn(() => Effect.succeed([])),
        scrapeWithContext: vi.fn((_site: string, url: string) =>
          Effect.succeed({ html: ARTICLE_HTML_WITHOUT_DATE, statusCode: 200, url }),
        ),
      };
      const fallbackSource = makePokeBeachArticleSource({
        bqIngest: fallbackBqIngest,
        browserScraper: fallbackScraper,
      });

      await Effect.runPromise(
        fallbackSource.work(
          {
            id: "test-article",
            metadata: {
              category: "strategy",
              publishedAt: "2026-02-30",
              title: "Test Article Title",
              url: "https://www.pokebeach.com/2026/05/test-article",
            },
          },
          { runId: "run-123", source: "pokebeach-articles" },
        ),
      );

      expect(fallbackBqIngest.appendItems).toHaveBeenCalledWith(
        expect.arrayContaining([
          expect.objectContaining({
            published_at: null,
            source_item_id: "test-article",
          }),
        ]),
      );
    });

    it("writes null published_at when discovery and article page both lack a date", async () => {
      const fallbackBqIngest: BigQueryIngest = {
        appendItems: vi.fn(() => Effect.succeed({ appendedCount: 1, collapsedCount: 0 })),
      };
      const fallbackScraper: BrowserScraper = {
        scrapeMultiple: vi.fn(() => Effect.succeed([])),
        scrapeWithContext: vi.fn((_site: string, url: string) =>
          Effect.succeed({
            html: url === "https://www.pokebeach.com/" ? HOMEPAGE_HTML : ARTICLE_HTML_WITHOUT_DATE,
            statusCode: 200,
            url,
          }),
        ),
      };
      const fallbackSource = makePokeBeachArticleSource({
        bqIngest: fallbackBqIngest,
        browserScraper: fallbackScraper,
      });

      const units = await Effect.runPromise(
        fallbackSource.discover({ lastRun: null, params: {} }),
      );
      const unit = units[0];
      expect(unit).toBeDefined();
      if (unit === undefined) return;

      await Effect.runPromise(
        fallbackSource.work(unit, { runId: "run-123", source: "pokebeach-articles" }),
      );

      expect(fallbackBqIngest.appendItems).toHaveBeenCalledWith(
        expect.arrayContaining([
          expect.objectContaining({
            published_at: null,
            source_item_id: "best-decks-for-format",
          }),
        ]),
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
          previousWatermark: { processedIds: ["old-slug"], syncedAt: "2026-01-01" },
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
          },
          succeededIds: ["best-decks-for-format", "new-cards-revealed"],
        }),
      );

      expect(watermark).toEqual(expect.objectContaining({
        processedIds: expect.arrayContaining(["old-slug", "best-decks-for-format", "new-cards-revealed"]),
      }));
    });
  });
});
