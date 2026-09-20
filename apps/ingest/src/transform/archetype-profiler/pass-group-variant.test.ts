import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import type { PassContext } from "../types.js";
import type { WeightedDecklistItem } from "./types.js";

import { groupVariantPass } from "./pass-group-variant.js";

const makeItem = (overrides: Partial<WeightedDecklistItem> = {}): WeightedDecklistItem => ({
  archetype: "Dragapult ex",
  cards: [
    { category: "pokemon", count: 4, name: "Dragapult", number: "1", set: "TEF" },
    { category: "pokemon", count: 2, name: "Dusknoir", number: "2", set: "TEF" },
    { category: "trainer", count: 4, name: "Rare Candy", number: "3", set: "TEF" },
    { category: "energy", count: 10, name: "Psychic Energy", number: "4", set: "TEF" },
  ],
  placement: 1,
  player: "Test",
  sourceItemId: "1",
  tournamentDate: "2025-10-01",
  tournamentName: "Test Regional",
  variantName: "Dragapult Dusknoir",
  weight: 1.0,
  ...overrides,
});

const mockCtx: PassContext = {
  // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- test mock
  llm: {} as PassContext["llm"],
  params: {},
  passOutputs: {},
  runId: "test-run-1",
};

describe("groupVariantPass", () => {
  it("groups a single archetype into a profile", async () => {
    const items = [makeItem(), makeItem({ placement: 2, sourceItemId: "2" })];
    const result = await Effect.runPromise(
      groupVariantPass.execute(items, { ...mockCtx, params: { minDistinctLists: 1 } }),
    );

    expect(result).toHaveLength(1);
    expect(result[0].archetype).toBe("Dragapult Dusknoir");
    expect(result[0].variantName).toBe("Dragapult Dusknoir");
    expect(result[0].parentArchetype).toBe("Dragapult ex");
    expect(result[0].totalWeightedLists).toBe(2);
  });

  it("computes core cards at >= 85% inclusion", async () => {
    const items = [makeItem(), makeItem({ sourceItemId: "2" })];
    const result = await Effect.runPromise(
      groupVariantPass.execute(items, { ...mockCtx, params: { minDistinctLists: 1 } }),
    );

    const coreNames = result[0].coreCards.map((c) => c.name);
    expect(coreNames).toContain("Dragapult");
    expect(coreNames).toContain("Dusknoir");
    expect(coreNames).toContain("Rare Candy");
    expect(coreNames).toContain("Psychic Energy");
  });

  it("drops archetypes below minDistinctLists", async () => {
    const items = [makeItem()];
    const result = await Effect.runPromise(
      groupVariantPass.execute(items, { ...mockCtx, params: { minDistinctLists: 5 } }),
    );

    expect(result).toHaveLength(0);
  });

  it("groups variants of the same coarse archetype separately", async () => {
    const items = [
      makeItem(),
      makeItem({ sourceItemId: "3", variantName: "Dragapult Blaziken" }),
    ];
    const result = await Effect.runPromise(
      groupVariantPass.execute(items, { ...mockCtx, params: { minDistinctLists: 1 } }),
    );

    expect(result).toHaveLength(2);
    expect(result.map((p) => p.variantName)).toContain("Dragapult Dusknoir");
    expect(result.map((p) => p.variantName)).toContain("Dragapult Blaziken");
    expect(result.every((p) => p.parentArchetype === "Dragapult ex")).toBe(true);
  });

  it("falls back to archetype when variantName is empty", async () => {
    const items = [makeItem({ archetype: "Raging Bolt Ogerpon", variantName: "" })];
    const result = await Effect.runPromise(
      groupVariantPass.execute(items, { ...mockCtx, params: { minDistinctLists: 1 } }),
    );

    expect(result).toHaveLength(1);
    expect(result[0].archetype).toBe("Raging Bolt Ogerpon");
    expect(result[0].variantName).toBe("Raging Bolt Ogerpon");
    expect(result[0].parentArchetype).toBe("Raging Bolt Ogerpon");
  });

  it("uses distinct source item IDs for sampleSize and the floor", async () => {
    const items = [
      makeItem({ sourceItemId: "same-list" }),
      makeItem({ sourceItemId: "same-list", weight: 100 }),
    ];
    const result = await Effect.runPromise(
      groupVariantPass.execute(items, { ...mockCtx, params: { minDistinctLists: 2 } }),
    );

    expect(result).toHaveLength(0);
  });

  it("emits sample size and tier breakdown from distinct lists", async () => {
    const items = [
      makeItem({ eventTier: "online", sourceItemId: "one" }),
      makeItem({ eventTier: "online", sourceItemId: "one", weight: 0.5 }),
      makeItem({ eventTier: "regional", sourceItemId: "two" }),
      makeItem({ eventTier: undefined, sourceItemId: "three" }),
    ];
    const result = await Effect.runPromise(
      groupVariantPass.execute(items, { ...mockCtx, params: { minDistinctLists: 3 } }),
    );

    expect(result[0].sampleSize).toBe(3);
    expect(result[0].tierBreakdown).toEqual({ official: 1, online: 1, regional: 1 });
  });

  it("handles multiple archetypes", async () => {
    const items = [
      makeItem(),
      makeItem({ archetype: "Raging Bolt Ogerpon", sourceItemId: "3", variantName: "Raging Bolt Ogerpon" }),
    ];
    const result = await Effect.runPromise(
      groupVariantPass.execute(items, { ...mockCtx, params: { minDistinctLists: 1 } }),
    );

    expect(result).toHaveLength(2);
  });
});
