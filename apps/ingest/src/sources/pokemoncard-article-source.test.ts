import { Effect } from "effect";
import { describe, expect, it, vi } from "vitest";

import type { BigQueryIngest } from "../bigquery/ingest.js";
import type { BrowserScraper } from "../browser-scrape.js";

import { makePokemonCardArticleSource } from "./pokemoncard-article-source.js";

// --- Mocks ---

const mockBqIngest: BigQueryIngest = {
  appendItems: vi.fn(() => Effect.succeed({ appendedCount: 1, collapsedCount: 0 })),
};

const LISTING_HTML = `
<html><body>
  <a href="https://pokemoncard.io/article/pokemon-monthly-meta-report-may-2026">
    Meta Report
    Pokémon Monthly Meta Report - May 2026
    Welcome to the PokemonCard monthly meta report...
    Genesis
    ·
    May 31, 2026
    240
  </a>
  <a href="https://pokemoncard.io/article/tournament-results-euic-2026">
    Tournament Result
    Tournament Results: EUIC 2026
    The European International Championships concluded!
    Genesis
    ·
    Mar 15, 2026
    500
  </a>
</body></html>
`;

const ARTICLE_HTML = `
<html><body>
  <article>
    <div class="author">Genesis</div>
    <h1>Pokémon Monthly Meta Report - May 2026</h1>
    <p>Welcome to the PokemonCard monthly meta report for Pokémon TCG.
    This month Dragapult ex led our meta tier list with strong tournament results.
    We analyze the top decks and their matchups for competitive play.</p>
  </article>
</body></html>
`;

const mockBrowserScraper: BrowserScraper = {
  scrapeMultiple: vi.fn(() => Effect.succeed([])),
  scrapeWithContext: vi.fn((_context: string, url: string) => {
    if (url.includes("/articles")) {
      return Effect.succeed({ html: LISTING_HTML, statusCode: 200, url });
    }
    return Effect.succeed({ html: ARTICLE_HTML, statusCode: 200, url });
  }),
};

// --- Tests ---

describe("makePokemonCardArticleSource", () => {
  const source = makePokemonCardArticleSource({
    bqIngest: mockBqIngest,
    browserScraper: mockBrowserScraper,
  });

  it("has correct name", () => {
    expect(source.name).toBe("pokemoncard-articles");
  });

  describe("discover", () => {
    it("returns work units for articles", async () => {
      const units = await Effect.runPromise(
        source.discover({ lastRun: null, params: {} }),
      );

      expect(units).toHaveLength(2);
      expect(units[0].id).toBe("pokemon-monthly-meta-report-may-2026");
      expect(units[0].metadata).toEqual({
        author: "Genesis",
        category: "meta-analysis",
        publishedAt: "2026-05-31",
        title: "Pokémon Monthly Meta Report - May 2026",
        url: "https://pokemoncard.io/article/pokemon-monthly-meta-report-may-2026",
      });
    });

    it("uses BrowserScraper with pokemoncard context", async () => {
      await Effect.runPromise(
        source.discover({ lastRun: null, params: {} }),
      );

      expect(mockBrowserScraper.scrapeWithContext).toHaveBeenCalledWith(
        "pokemoncard",
        "https://pokemoncard.io/articles",
        { waitForSelector: "a[href*='/article/']" },
      );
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
            source: "pokemoncard-articles",
            startedAt: new Date(),
            status: "completed",
            watermark: { processedIds: ["pokemon-monthly-meta-report-may-2026"], syncedAt: "" },
          },
          params: {},
        }),
      );

      expect(units).toHaveLength(1);
      expect(units[0].id).toBe("tournament-results-euic-2026");
    });
  });

  describe("work", () => {
    it("scrapes article and writes to BigQuery", async () => {
      const unit = {
        id: "pokemon-monthly-meta-report-may-2026",
        metadata: {
          author: "Genesis",
          category: "meta-analysis",
          publishedAt: "2026-05-31",
          title: "Pokémon Monthly Meta Report - May 2026",
          url: "https://pokemoncard.io/article/pokemon-monthly-meta-report-may-2026",
        },
      };

      const result = await Effect.runPromise(
        source.work(unit, { runId: "run-123", source: "pokemoncard-articles" }),
      );

      expect(result).toEqual({ rowsWritten: 1 });
      expect(mockBrowserScraper.scrapeWithContext).toHaveBeenCalledWith(
        "pokemoncard",
        "https://pokemoncard.io/article/pokemon-monthly-meta-report-may-2026",
        { waitForSelector: "article, .article-body, .article-content" },
      );
      expect(mockBqIngest.appendItems).toHaveBeenCalledWith(
        expect.arrayContaining([
          expect.objectContaining({
            category: "meta-analysis",
            content_type: "article",
            source: "pokemoncard",
            source_item_id: "pokemon-monthly-meta-report-may-2026",
            title: "Pokémon Monthly Meta Report - May 2026",
          }),
        ]),
      );
    });

    it("writes null published_at when discovery metadata has no date", async () => {
      const fallbackBqIngest: BigQueryIngest = {
        appendItems: vi.fn(() => Effect.succeed({ appendedCount: 1, collapsedCount: 0 })),
      };
      const fallbackSource = makePokemonCardArticleSource({
        bqIngest: fallbackBqIngest,
        browserScraper: mockBrowserScraper,
      });

      await Effect.runPromise(
        fallbackSource.work(
          {
            id: "pokemon-monthly-meta-report-may-2026",
            metadata: {
              author: "Genesis",
              category: "meta-analysis",
              title: "Pokémon Monthly Meta Report - May 2026",
              url: "https://pokemoncard.io/article/pokemon-monthly-meta-report-may-2026",
            },
          },
          { runId: "run-123", source: "pokemoncard-articles" },
        ),
      );

      expect(fallbackBqIngest.appendItems).toHaveBeenCalledWith(
        expect.arrayContaining([
          expect.objectContaining({
            published_at: null,
            source_item_id: "pokemon-monthly-meta-report-may-2026",
          }),
        ]),
      );
    });
  });

  describe("computeWatermark", () => {
    it("merges processed slugs from previous watermark", async () => {
      // Trigger discovery to populate lastDiscoveredSlugs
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
            source: "pokemoncard-articles",
            startedAt: new Date(),
            status: "completed",
          },
          succeededIds: ["pokemon-monthly-meta-report-may-2026", "tournament-results-euic-2026"],
        }),
      );

      expect(watermark).toEqual(expect.objectContaining({
        processedIds: expect.arrayContaining([
          "old-slug",
          "pokemon-monthly-meta-report-may-2026",
          "tournament-results-euic-2026",
        ]),
      }));
    });
  });
});
