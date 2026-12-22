import { Effect } from "effect";
import { describe, expect, it, vi } from "vitest";

import type { BigQueryIngest } from "../bigquery/ingest.js";
import type { BrowserScraper } from "../browser-scrape.js";

import { makePokemonRulesSource } from "./pokemon-rules-source.js";

const mockBqIngest: BigQueryIngest = {
  appendItems: vi.fn(() => Effect.succeed({ appendedCount: 1, collapsedCount: 0 })),
};

const mockBrowserScraper: BrowserScraper = {
  scrapeMultiple: vi.fn(() => Effect.succeed([])),
  scrapeWithContext: vi.fn(() => Effect.succeed({ html: "", statusCode: 200, url: "" })),
};

describe("pokemon-rules source", () => {
  describe("computeWatermark", () => {
    it("carries previous content hashes forward", async () => {
      const source = makePokemonRulesSource({
        bqIngest: mockBqIngest,
        browserScraper: mockBrowserScraper,
      });

      const watermark = await Effect.runPromise(
        source.computeWatermark!({
          params: {},
          previousWatermark: {
            contentHashes: { rulebook: "hash-1" },
            syncedAt: "2026-01-01T00:00:00.000Z",
          },
          run: {
            completedAt: new Date("2026-01-02T00:00:00.000Z"),
            errors: [],
            id: "run-2",
            itemsFailed: 0,
            itemsProcessed: 0,
            source: "pokemon-rules",
            startedAt: new Date("2026-01-02T00:00:00.000Z"),
            status: "completed",
          },
          succeededIds: [],
        }),
      );

      expect(watermark.contentHashes).toEqual({ rulebook: "hash-1" });
    });
  });
});
