import { Effect } from "effect";
import { describe, expect, it, vi } from "vitest";

import type { BigQueryIngest } from "../bigquery/ingest.js";

import { makePokeGymArticleSource } from "./pokegym-article-source.js";

// --- Mocks ---

const mockBqIngest: BigQueryIngest = {
  loadItems: vi.fn(() => Effect.succeed({ insertedCount: 1, skippedCount: 0 })),
  mergeItems: vi.fn(() => Effect.succeed({ insertedCount: 0, mergedCount: 1, updatedCount: 1 })),
};

// Mock the discovery fetch
vi.mock("../pokegym/scraper.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../pokegym/scraper.js")>();
  return {
    ...original,
    discoverArticles: vi.fn(() =>
      Promise.resolve({
        articles: [
          {
            author: "PokePop",
            bodyHtml: "<p>Full ruling text with <strong>Ancient Bulwark</strong> details.</p>",
            category: "rules-update",
            publishedAt: "2026-07-03",
            slug: "me-pitch-black-faqs",
            tags: ["Prerelease FAQs", "Professor News"],
            title: "ME: Pitch Black FAQs — Competitive Pokemon TCG Rulings",
            url: "https://pokegym.net/2026/07/03/me-pitch-black-faqs/",
          },
          {
            author: "Author2",
            bodyHtml: "<p>Regional recap.</p>",
            category: "tournament-results",
            publishedAt: "2026-06-15",
            slug: "regional-tournament-recap",
            tags: ["Tournaments"],
            title: "Regional Tournament Recap for Pokemon TCG",
            url: "https://pokegym.net/2026/06/15/regional-tournament-recap/",
          },
        ],
        statusCode: 200,
      }),
    ),
  };
});

// --- Tests ---

describe("makePokeGymArticleSource", () => {
  const source = makePokeGymArticleSource({ bqIngest: mockBqIngest });

  it("has correct name", () => {
    expect(source.name).toBe("pokegym-articles");
  });

  describe("discover", () => {
    it("returns work units for RSS items", async () => {
      const units = await Effect.runPromise(
        source.discover({ lastRun: null, params: {} }),
      );

      expect(units).toHaveLength(2);
      expect(units[0].id).toBe("me-pitch-black-faqs");
      expect(units[0].metadata).toMatchObject({
        author: "PokePop",
        category: "rules-update",
        publishedAt: "2026-07-03",
        title: "ME: Pitch Black FAQs — Competitive Pokemon TCG Rulings",
        url: "https://pokegym.net/2026/07/03/me-pitch-black-faqs/",
      });
    });

    it("skips slugs already in watermark", async () => {
      const units = await Effect.runPromise(
        source.discover({
          lastRun: {
            completedAt: new Date(),
            errors: [],
            id: "prev",
            itemsFailed: 0,
            itemsProcessed: 0,
            source: "pokegym-articles",
            startedAt: new Date(),
            status: "completed",
            watermark: { processedIds: ["me-pitch-black-faqs"], syncedAt: "" },
          },
          params: {},
        }),
      );

      expect(units).toHaveLength(1);
      expect(units[0].id).toBe("regional-tournament-recap");
    });
  });

  describe("work", () => {
    it("extracts body text from RSS-provided HTML and writes to BQ", async () => {
      const unit = {
        id: "me-pitch-black-faqs",
        metadata: {
          author: "PokePop",
          bodyHtml: "<p>Hello <strong>world</strong>.</p>",
          category: "rules-update",
          publishedAt: "2026-07-03",
          tags: ["Prerelease FAQs"],
          title: "ME: Pitch Black FAQs — Competitive Pokemon TCG",
          url: "https://pokegym.net/2026/07/03/me-pitch-black-faqs/",
        },
      };

      const result = await Effect.runPromise(
        source.work(unit, { runId: "run-123", source: "pokegym-articles" }),
      );

      expect(result).toEqual({ rowsWritten: 1 });
      expect(mockBqIngest.mergeItems).toHaveBeenCalled();

      const [rows] = vi.mocked(mockBqIngest.mergeItems).mock.calls.at(-1) ?? [];
      expect(rows?.[0]).toMatchObject({
        category: "rules-update",
        content_type: "article",
        source: "pokegym",
        source_item_id: "me-pitch-black-faqs",
        tags: ["Prerelease FAQs"],
      });
      const meta = rows?.[0]?.metadata;
      expect(meta).toMatchObject({
        author: "PokePop",
        body_text: "Hello world.",
        word_count: 2,
      });
    });

    it("skips off-topic titles", async () => {
      const unit = {
        id: "off-topic",
        metadata: {
          bodyHtml: "<p>Body.</p>",
          publishedAt: "2026-07-03",
          title: "Digimon TCG expansion — off-topic",
          url: "https://pokegym.net/2026/07/03/off-topic/",
        },
      };

      const result = await Effect.runPromise(
        source.work(unit, { runId: "run-124", source: "pokegym-articles" }),
      );

      expect(result).toMatchObject({ rowsWritten: 0, skipped: "off-topic" });
    });
  });
});
