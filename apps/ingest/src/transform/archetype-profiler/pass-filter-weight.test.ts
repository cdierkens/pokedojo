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
  event_tier?: string;
  placement?: number;
  platform?: string;
  player_count?: number;
  sourceItemId?: string;
  tournament_date?: string;
  tournament_id?: string;
  tournament_url?: string;
}): RawItemRow {
  const metadata = {
    archetype: overrides.archetype ?? "Dragapult Dusknoir",
    cards: overrides.cards ?? [
      { category: "pokemon", count: 4, name: "Dragapult ex", number: "130", set: "SV6" },
    ],
    event_tier: overrides.event_tier,
    placement: overrides.placement ?? 1,
    platform: overrides.platform,
    player: "Test Player",
    player_count: overrides.player_count,
    tournament_date: overrides.tournament_date ?? RECENT_DATE,
    tournament_id: overrides.tournament_id,
    tournament_name: "Test Regional",
    tournament_url: overrides.tournament_url,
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
    minDistinctLists: 1,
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

  it("drops archetypes below minDistinctLists", async () => {
    const ctx: PassContext = {
      ...mockCtx,
      params: { ...mockCtx.params, minDistinctLists: 100 },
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

  it("applies minDistinctLists using distinct source item IDs", async () => {
    const ctx: PassContext = {
      ...mockCtx,
      params: { ...mockCtx.params, minDistinctLists: 2 },
    };

    const duplicateRows = [
      makeItem({ sourceItemId: "same-list" }),
      makeItem({ sourceItemId: "same-list" }),
    ];

    const result = await Effect.runPromise(
      filterWeightPass.execute(duplicateRows, ctx),
    );

    expect(result).toHaveLength(0);
  });

  it("propagates event provenance fields", async () => {
    const items = [
      makeItem({
        event_tier: "online",
        platform: "play-limitless",
        player_count: 105,
        tournament_id: "6aad6f9ce905c1db687444f5",
        tournament_url: "https://play.limitlesstcg.com/tournament/6aad6f9ce905c1db687444f5",
      }),
    ];

    const result = await Effect.runPromise(
      filterWeightPass.execute(items, mockCtx),
    );

    expect(result[0]).toMatchObject({
      eventTier: "online",
      platform: "play-limitless",
      tournamentId: "6aad6f9ce905c1db687444f5",
      tournamentUrl: "https://play.limitlesstcg.com/tournament/6aad6f9ce905c1db687444f5",
    });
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
  it("uses the detected format's rotation date when formatStart is absent", async () => {
    const ctx: PassContext = {
      ...mockCtx,
      params: { format: "TEF-PBL", halfLife: 60, minDistinctLists: 1 },
    };
    const items = [
      makeItem({ tournament_date: "2026-04-09" }),
      makeItem({ tournament_date: "2026-04-10" }),
      makeItem({ tournament_date: RECENT_DATE }),
    ];

    const result = await Effect.runPromise(filterWeightPass.execute(items, ctx));

    expect(result.map((r) => r.tournamentDate)).toEqual(["2026-04-10", RECENT_DATE]);
  });
  it("drops Limitless's unclassified \"Other\" bucket", async () => {
    const items = [
      makeItem({ archetype: "Other" }),
      makeItem({ archetype: "other" }),
      makeItem({ archetype: "Dragapult" }),
    ];

    const result = await Effect.runPromise(filterWeightPass.execute(items, mockCtx));

    expect(result.map((r) => r.archetype)).toEqual(["Dragapult"]);
  });
});
