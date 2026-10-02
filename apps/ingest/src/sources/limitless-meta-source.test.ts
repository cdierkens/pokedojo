import { Effect } from "effect";
import { describe, expect, it, vi } from "vitest";

import { makeLimitlessMetaSource } from "./limitless-meta-source.js";

// --- Mock deps ---

function makeMockBqIngest() {
  return {
    loadItems: vi.fn().mockReturnValue(Effect.succeed({ insertedCount: 1, skippedCount: 0 })),
    mergeItems: vi.fn().mockReturnValue(Effect.succeed({ insertedCount: 0, mergedCount: 1, updatedCount: 1 })),
  };
}

// --- Mock scraper ---

const mockDecks = [
  {
    deckId: "284",
    format: "TEF-POR",
    name: "Dragapult ex",
    points: 3249,
    pokemonIcons: ["dragapult"],
    rank: 1,
    sharePct: 42.74,
  },
  {
    deckId: "280",
    format: "TEF-POR",
    name: "Raging Bolt ex",
    points: 555,
    pokemonIcons: ["raging-bolt"],
    rank: 2,
    sharePct: 7.3,
  },
];

vi.mock("../limitless/meta-scraper.js", () => ({
  fetchMetaSnapshot: () => Effect.succeed({ decks: mockDecks, detectedFormat: "TEF-POR" }),
}));

// --- Tests ---

describe("limitless-meta source", () => {
  it("discover returns one work unit per archetype", async () => {
    const bqIngest = makeMockBqIngest();
    const source = makeLimitlessMetaSource({ bqIngest });

    const units = await Effect.runPromise(
      source.discover({ lastRun: null, params: {} }),
    );

    expect(units).toHaveLength(2);
    expect(units[0].id).toBe("284");
    expect(units[1].id).toBe("280");
  });

  it("discover attaches metadata to work units", async () => {
    const bqIngest = makeMockBqIngest();
    const source = makeLimitlessMetaSource({ bqIngest });

    const units = await Effect.runPromise(
      source.discover({ lastRun: null, params: {} }),
    );

    expect(units[0].metadata).toEqual({
      deckId: "284",
      format: "TEF-POR",
      name: "Dragapult ex",
      points: 3249,
      pokemonIcons: ["dragapult"],
      rank: 1,
      sharePct: 42.74,
    });
  });

  it("work writes correct BQ row", async () => {
    const bqIngest = makeMockBqIngest();
    const source = makeLimitlessMetaSource({ bqIngest });

    const unit = {
      id: "284",
      metadata: {
        deckId: "284",
        format: "TEF-POR",
        name: "Dragapult ex",
        points: 3249,
        pokemonIcons: ["dragapult"],
        rank: 1,
        sharePct: 42.74,
      },
    };

    await Effect.runPromise(
      source.work(unit, { runId: "run-123", source: "limitless-meta" }),
    );

    expect(bqIngest.mergeItems).toHaveBeenCalledTimes(1);
    const rows = bqIngest.mergeItems.mock.calls[0][0];
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      category: "meta-analysis",
      content_type: "meta_snapshot",
      row_id: "limitless:meta:284",
      source: "limitless",
      source_item_id: "284",
      tags: ["dragapult"],
      title: "Dragapult ex",
    });
    expect(rows[0].metadata).toMatchObject({
      deck_id: "284",
      format: "TEF-POR",
      points: 3249,
      rank: 1,
      share_pct: 42.74,
    });
  });

  it("computeWatermark returns empty object (no dedup)", async () => {
    const bqIngest = makeMockBqIngest();
    const source = makeLimitlessMetaSource({ bqIngest });

    const watermark = await Effect.runPromise(
      source.computeWatermark!({
        params: {},
        run: {
          completedAt: null,
          errors: [],
          id: "run-123",
          itemsFailed: 0,
          itemsProcessed: 0,
          metadata: {},
          source: "limitless-meta",
          startedAt: new Date(),
          status: "running",
          watermark: undefined,
        },
        succeededIds: [],
      }),
    );

    expect(watermark).toEqual({});
  });

  it("getDiscoveryMetadata returns empty object (format auto-detected)", () => {
    const bqIngest = makeMockBqIngest();
    const source = makeLimitlessMetaSource({ bqIngest });

    const meta = source.getDiscoveryMetadata!();
    expect(meta).toEqual({});
  });
});
