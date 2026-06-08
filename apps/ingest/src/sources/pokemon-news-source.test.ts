import { Effect } from "effect";
import { describe, expect, it, vi } from "vitest";

import type { BigQueryIngest } from "../bigquery/ingest.js";
import type { BrowserScraper } from "../browser-scrape.js";

import { makePokemonNewsSource } from "./pokemon-news-source.js";

// --- Fixture HTML ---

const LISTING_HTML = `
<html><body>
<div class="news-list"><ul>
  <li><a href="/us/pokemon-news/new-expansion-announced">
    <div class="content-block"><div class="news-article">
      <img src="https://assets.pokemon.com/img1.jpg" alt="Expansion" />
      <div class="news-wrapper">
        <div class="date-and-tags"><p class="date">May 20, 2026</p><p class="tags">Trading Card Game</p></div>
        <h3>New Expansion Announced for Pokémon TCG</h3>
        <p class="hidden-mobile">A new expansion is coming this summer.</p>
      </div>
    </div></div>
  </a></li>
  <li><a href="/us/pokemon-news/worlds-2026-location">
    <div class="content-block"><div class="news-article">
      <div class="news-wrapper">
        <div class="date-and-tags"><p class="date">May 18, 2026</p><p class="tags">Play! Pokémon</p></div>
        <h3>2026 World Championships Location Revealed</h3>
        <p class="hidden-mobile">The biggest event of the year heads to Tokyo.</p>
      </div>
    </div></div>
  </a></li>
</ul></div>
</body></html>
`;

// --- Mocks ---

const mockBqIngest: BigQueryIngest = {
  loadItems: vi.fn(() => Effect.succeed({ insertedCount: 1, skippedCount: 0 })),
  mergeItems: vi.fn(() => Effect.succeed({ insertedCount: 1, mergedCount: 1, updatedCount: 0 })),
};

const mockBrowserScraper: BrowserScraper = {
  scrapeMultiple: vi.fn(() => Effect.succeed([])),
  scrapeWithContext: vi.fn(() =>
    Effect.succeed({
      html: LISTING_HTML,
      statusCode: 200,
      url: "https://www.pokemon.com/us/pokemon-news/",
    }),
  ),
};

// --- Tests ---

describe("makePokemonNewsSource", () => {
  const source = makePokemonNewsSource({
    bqIngest: mockBqIngest,
    browserScraper: mockBrowserScraper,
  });

  it("has correct name", () => {
    expect(source.name).toBe("pokemon-news");
  });

  describe("discover", () => {
    it("returns work units from listing page", async () => {
      const units = await Effect.runPromise(
        source.discover({ lastRun: null, params: {} }),
      );

      expect(units).toHaveLength(2);
      expect(units[0].id).toBe("new-expansion-announced");
      expect(units[0].metadata).toEqual({
        category: "set-reveal",
        imageUrl: "https://assets.pokemon.com/img1.jpg",
        publishedAt: "2026-05-20",
        summary: "A new expansion is coming this summer.",
        title: "New Expansion Announced for Pokémon TCG",
        url: "https://www.pokemon.com/us/pokemon-news/new-expansion-announced",
      });
    });

    it("uses BrowserScraper with pokemon context", async () => {
      await Effect.runPromise(
        source.discover({ lastRun: null, params: {} }),
      );

      expect(mockBrowserScraper.scrapeWithContext).toHaveBeenCalledWith(
        "pokemon",
        "https://www.pokemon.com/us/pokemon-news/",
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
            itemsProcessed: 1,
            source: "pokemon-news",
            startedAt: new Date(),
            status: "completed",
            watermark: { processedIds: ["new-expansion-announced"], syncedAt: "" },
          },
          params: {},
        }),
      );

      expect(units).toHaveLength(1);
      expect(units[0].id).toBe("worlds-2026-location");
    });

    it("returns empty on non-200 status", async () => {
      const scraperWith404: BrowserScraper = {
        scrapeMultiple: vi.fn(() => Effect.succeed([])),
        scrapeWithContext: vi.fn(() =>
          Effect.succeed({ html: "", statusCode: 403, url: "" }),
        ),
      };

      const source404 = makePokemonNewsSource({
        bqIngest: mockBqIngest,
        browserScraper: scraperWith404,
      });

      const units = await Effect.runPromise(
        source404.discover({ lastRun: null, params: {} }),
      );

      expect(units).toEqual([]);
    });
  });

  describe("work", () => {
    it("writes article metadata to BigQuery", async () => {
      const unit = {
        id: "new-expansion-announced",
        metadata: {
          category: "set-reveal",
          imageUrl: "https://assets.pokemon.com/img1.jpg",
          publishedAt: "2026-05-20",
          summary: "A new expansion is coming this summer.",
          title: "New Expansion Announced for Pokémon TCG",
          url: "https://www.pokemon.com/us/pokemon-news/new-expansion-announced",
        },
      };

      const result = await Effect.runPromise(
        source.work(unit, { runId: "run-456", source: "pokemon-news" }),
      );

      expect(result).toEqual({ rowsWritten: 1 });
      expect(mockBqIngest.mergeItems).toHaveBeenCalledWith(
        expect.arrayContaining([
          expect.objectContaining({
            category: "set-reveal",
            content_type: "article",
            source: "pokemon-com",
            source_item_id: "new-expansion-announced",
            title: "New Expansion Announced for Pokémon TCG",
          }),
        ]),
        ["source_item_id", "source", "content_type"],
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
          run: {
            completedAt: new Date(),
            errors: [],
            id: "run-1",
            itemsFailed: 0,
            itemsProcessed: 2,
            metadata: source.getDiscoveryMetadata?.() ?? {},
            source: "pokemon-news",
            startedAt: new Date(),
            status: "completed",
            succeededIds: ["new-expansion-announced", "worlds-2026-location"],
            watermark: { processedIds: ["old-slug"], syncedAt: "2026-01-01" },
          },
        }),
      );

      expect(watermark).toEqual(expect.objectContaining({
        processedIds: expect.arrayContaining([
          "old-slug",
          "new-expansion-announced",
          "worlds-2026-location",
        ]),
      }));
    });
  });
});
