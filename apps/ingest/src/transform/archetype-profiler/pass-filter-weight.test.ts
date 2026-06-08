import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import type { RawItemRow } from "../../bigquery/schema.js";
import type { PassContext } from "../types.js";

import { filterWeightPass } from "./pass-filter-weight.js";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

// Use a recent date so recency weight is high
const RECENT_DATE = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

function makeItem(overrides: {
  archetype?: string;
  cards?: { category: string; count: number; name: string; number: string; set: string }[];
  placement?: number;
  sourceItemId?: string;
  tournament_date?: string;
}): RawItemRow {
  const metadata = {
    archetype: overrides.archetype ?? "Dragapult Dusknoir",
    cards: overrides.cards ?? [
      { category: "pokemon", count: 4, name: "Dragapult ex", number: "130", set: "SV6" },
    ],
    placement: overrides.placement ?? 1,
    player: "Test Player",
    tournament_date: overrides.tournament_date ?? RECENT_DATE,
    tournament_name: "Test Regional",
  };

  return {
    category: "tournament-results",
    content_hash: "abc123",
    content_type: "deck_list",
    ingested_at: "2025-06-06T00:00:00Z",
    metadata,
    published_at: "2025-06-01T00:00:00Z",
    row_id: "test-row-1",
    run_id: "test-run",
    source: "limitless",
    source_item_id: overrides.sourceItemId ?? `limitless-${Math.random()}`,
    tags: [],
    title: "Test Decklist",
  };
}

const mockCtx: PassContext = {
  // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- test mock
  llm: {} as PassContext["llm"],
  params: {
    formatStart: "2025-01-01",
    halfLife: 60,
    minWeightedLists: 0.1,
  },
  passOutputs: {},
  runId: "test-run-1",
};

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("filterWeightPass", () => {
  it("computes weight for valid items", async () => {
    const items = [makeItem({ placement: 1 }), makeItem({ placement: 8 })];

    const result = await Effect.runPromise(
      filterWeightPass.execute(items, mockCtx),
    );

    expect(result).toHaveLength(2);
    expect(result[0].weight).toBeGreaterThan(0);
    expect(result[0].weight).toBeGreaterThan(result[1].weight);
  });

  it("filters items before formatStart", async () => {
    const items = [
      makeItem({ tournament_date: "2024-08-01" }),
      makeItem({ tournament_date: RECENT_DATE }),
    ];

    const result = await Effect.runPromise(
      filterWeightPass.execute(items, mockCtx),
    );

    expect(result).toHaveLength(1);
    expect(result[0].tournamentDate).toBe(RECENT_DATE);
  });

  it("drops archetypes below minWeightedLists", async () => {
    const ctx: PassContext = {
      ...mockCtx,
      params: { ...mockCtx.params, minWeightedLists: 100 },
    };

    const items = [makeItem({}), makeItem({})];

    const result = await Effect.runPromise(
      filterWeightPass.execute(items, ctx),
    );

    expect(result).toHaveLength(0);
  });

  it("skips items with invalid metadata", async () => {
    const badItem: RawItemRow = {
      category: "tournament-results",
      content_hash: "bad",
      content_type: "deck_list",
      ingested_at: "2025-06-06T00:00:00Z",
      metadata: { invalid: true },
      published_at: "2025-06-01T00:00:00Z",
      row_id: "bad-row",
      run_id: "test-run",
      source: "limitless",
      source_item_id: "bad-item",
      tags: [],
      title: "Bad Item",
    };

    const result = await Effect.runPromise(
      filterWeightPass.execute([badItem, makeItem({})], mockCtx),
    );

    expect(result).toHaveLength(1);
  });

  it("preserves archetype and card data in output", async () => {
    const items = [makeItem({ archetype: "Lugia Archeops" })];

    const result = await Effect.runPromise(
      filterWeightPass.execute(items, mockCtx),
    );

    expect(result[0].archetype).toBe("Lugia Archeops");
    expect(result[0].cards).toHaveLength(1);
    expect(result[0].cards[0].name).toBe("Dragapult ex");
  });
});
