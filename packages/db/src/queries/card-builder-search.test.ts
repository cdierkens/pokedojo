import type { CardFunctionEntry } from "@pokedojo/types";

import { Effect } from "effect";
import { describe, expect, it, vi } from "vitest";

import type { CardFunctionQuery, CardFunctionSearchResponse } from "@pokedojo/logic";

import type { CardFunctionQueries } from "./card-functions.js";
import type { CardSearchResult } from "./card-search.js";
import type { StandardCardPoolService } from "./standard-card-pool.js";

import { makeCardBuilderSearch } from "./card-builder-search.js";
import { CardFunctionSearch } from "./card-function-search.js";

const HEAL: CardFunctionEntry = {
  confidence: 0.9,
  function: "heal",
  primary: true,
  scope: null,
  source: "item",
  strength: 0.9,
  target: "damage",
};

const card = (overrides: Partial<CardSearchResult> = {}): CardSearchResult => ({
  abilities: null,
  attacks: null,
  category: "Trainer",
  dexId: null,
  docId: "sv08-076",
  effect: "Heal 100 damage.",
  energyType: null,
  evolveFrom: null,
  hp: null,
  image: null,
  liveCode: "SSP",
  localId: "076",
  name: "Jumbo Ice Cream",
  rarity: "Uncommon",
  regulationMark: "H",
  resistances: null,
  retreat: null,
  searchTokens: ["heal", "damage"],
  setId: "sv08",
  setName: "Surging Sparks",
  stage: null,
  subtypes: null,
  suffix: null,
  trainerType: "Item",
  types: null,
  weaknesses: null,
  ...overrides,
});

const GRASS = card({
  category: "Energy",
  docId: "mee-001",
  energyType: "Normal",
  liveCode: "MEE",
  localId: "001",
  name: "Grass Energy",
  regulationMark: null,
  setId: "mee",
  setName: "Mega Evolution Energy",
  trainerType: null,
});

const PROMO = card({ docId: "swshp-PR-SW", liveCode: "SWSHP", localId: "PR-SW", name: "Promo Card" });

function fixture(poolCards: readonly CardSearchResult[] = [card(), GRASS, PROMO]) {
  const calls = { functionSearch: 0, listAll: 0, pool: 0 };
  const pool: StandardCardPoolService = {
    get: (options) =>
      Effect.sync(() => {
        calls.pool++;
        expect(options.includeBasicEnergy).toBe(true);
        return {
          byId: new Map(poolCards.map((c) => [c.docId, c])),
          cards: poolCards,
        };
      }),
  };
  const functions: CardFunctionQueries = {
    findByFunction: () => Effect.succeed([]),
    getForCard: () => Effect.succeed(null),
    getForCards: () => Effect.succeed(new Map()),
    listAll: () =>
      Effect.sync(() => {
        calls.listAll++;
        return new Map([["sv08-076", [HEAL]]]);
      }),
    listClassifiedIds: () => Effect.succeed(new Set()),
    listLowConfidence: () => Effect.succeed([]),
  };
  const seen: CardFunctionQuery[] = [];
  const functionSearch: CardFunctionSearch = {
    search: (query) =>
      Effect.sync(() => {
        calls.functionSearch++;
        seen.push(query);
        return {
          results: [],
          textFacets: query.textFacets ?? {},
          totalMatching: 0,
        } satisfies CardFunctionSearchResponse;
      }),
  };
  const search = makeCardBuilderSearch({ functionSearch, functions, now: () => 1_000_000, pool });
  return { calls, search, seen };
}

describe("CardBuilderSearch cards mode", () => {
  it("matches literal printing queries without calling function search (zero LLM path)", async () => {
    const { calls, search } = fixture();
    const result = await Effect.runPromise(
      search.search({ mode: "cards", ruleset: "standard", text: "SSP 76" }),
    );
    expect(calls.functionSearch).toBe(0);
    expect(result.results.map((r) => r.cardId)).toEqual(["sv08-076"]);
    expect(result.results[0]?.printing).toEqual({
      addable: true,
      collectorNumber: "76",
      liveCode: "SSP",
      ref: { collectorNumber: "76", setCode: "SSP" },
      setReleaseDate: "2024-11-08",
      unaddableReason: undefined,
    });
    expect(result.results[0]?.matchedEntries).toEqual([HEAL]);
    expect(result.totalMatching).toBe(1);
  });

  it("includes null-mark basic Energy, disables no-digit printings with reason, and applies clicked facets only", async () => {
    const { calls, search } = fixture();
    const energy = await Effect.runPromise(
      search.search({
        facets: { regulationMark: new Set(["h"]) },
        mode: "cards",
        ruleset: "standard",
        text: "grass",
        // textFacets must be ignored in cards mode
        textFacets: { type: new Set(["fire"]) },
      }),
    );
    expect(energy.results.map((r) => r.cardId)).toEqual(["mee-001"]);
    expect(energy.results[0]?.printing.addable).toBe(true);

    const promo = await Effect.runPromise(search.search({ mode: "cards", ruleset: "standard", text: "promo" }));
    expect(promo.results[0]?.printing).toMatchObject({
      addable: false,
      collectorNumber: "PR-SW",
      liveCode: "SWSHP",
      unaddableReason: "unsupported-collector-number",
    });
    expect(calls.functionSearch).toBe(0);
    expect(calls.listAll).toBe(1);
    expect(vi).toBeDefined();
  });

  it("applies function facet filters from clicked facets", async () => {
    const { search } = fixture();
    const heal = await Effect.runPromise(
      search.search({
        facets: { functions: new Set([{ function: "heal" }]) },
        mode: "cards",
        ruleset: "standard",
        text: "",
      }),
    );
    expect(heal.results.map((r) => r.cardId)).toEqual(["sv08-076"]);
  });
});

describe("CardBuilderSearch function mode", () => {
  it("delegates with prints mode and includes basic Energy", async () => {
    const { calls, search, seen } = fixture();
    await Effect.runPromise(search.search({ mode: "function", ruleset: "standard", text: "heal a big ex" }));
    expect(calls.functionSearch).toBe(1);
    expect(seen[0]).toMatchObject({ includeBasicEnergy: true, ruleset: "standard", unique: "prints" });
  });

  it("rejects non-standard rulesets", async () => {
    const { search } = fixture();
    const exit = await Effect.runPromiseExit(search.search({ mode: "cards", ruleset: "expanded", text: "x" }));
    expect(exit._tag).toBe("Failure");
  });
});
