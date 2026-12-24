import type { CardFunctionQuery, CardFunctionSearchResponse } from "@pokedojo/logic";
import type { CardFunctionEntry } from "@pokedojo/types";

import { Effect } from "effect";
import { describe, expect, it, vi } from "vitest";

import type { CardFunctionQueries } from "./card-functions.js";
import type { CardSearchResult } from "./card-search.js";
import type { StandardCardPoolService } from "./standard-card-pool.js";

import { CardBuilderSearchError, makeCardBuilderSearch } from "./card-builder-search.js";
import { CardFunctionSearch } from "./card-function-search.js";
import { FirestoreConnectionError } from "./errors.js";
import { STANDARD_POOL_TTL_MS } from "./standard-card-pool.js";

const deriveCalls = vi.hoisted(() => ({ count: 0 }));

vi.mock("@pokedojo/logic", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@pokedojo/logic")>();
  const derive = actual.derivePrintingIdentity;
  return {
    ...actual,
    derivePrintingIdentity: (input: Parameters<typeof derive>[0]) => {
      deriveCalls.count++;
      return derive(input);
    },
  };
});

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

function fixture(poolCards: readonly CardSearchResult[] = [card(), GRASS, PROMO], failListAll = false) {
  const calls = { functionSearch: 0, listAll: 0, pool: 0 };
  const nowRef = { value: 1_000_000 };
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
      Effect.suspend(() => {
        calls.listAll++;
        return failListAll
          ? Effect.fail(new FirestoreConnectionError("listAll", new Error("boom")))
          : Effect.succeed(new Map([["sv08-076", [HEAL]]]));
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
  const search = makeCardBuilderSearch({ functions, functionSearch, now: () => nowRef.value, pool });
  return { calls, nowRef, search, seen };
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

  it("rejects non-standard rulesets with RulesetNotPopulatedError", async () => {
    const { search } = fixture();
    const result = await Effect.runPromise(Effect.either(search.search({ mode: "cards", ruleset: "expanded", text: "x" })));
    expect(result._tag).toBe("Left");
    if (result._tag === "Left") expect(result.left._tag).toBe("RulesetNotPopulatedError");
  });
});

describe("CardBuilderSearch cards mode paging and cache", () => {
  it("slices to limit before deriving printing info and counts total matching", async () => {
    const cards = [1, 2, 3].map((i) => card({ docId: `sv08-00${i}`, localId: `00${i}`, name: `Card ${i}` }));
    const { search } = fixture(cards);
    deriveCalls.count = 0;
    const result = await Effect.runPromise(search.search({ limit: 1, mode: "cards", ruleset: "standard", text: "" }));
    expect(result.results).toHaveLength(1);
    expect(result.totalMatching).toBe(3);
    expect(deriveCalls.count).toBe(1);
  });

  it("caches function entries for the TTL then refreshes", async () => {
    const { calls, nowRef, search } = fixture();
    await Effect.runPromise(search.search({ mode: "cards", ruleset: "standard", text: "ice" }));
    await Effect.runPromise(search.search({ mode: "cards", ruleset: "standard", text: "ice" }));
    expect(calls.listAll).toBe(1);
    nowRef.value += STANDARD_POOL_TTL_MS + 1;
    await Effect.runPromise(search.search({ mode: "cards", ruleset: "standard", text: "ice" }));
    expect(calls.listAll).toBe(2);
  });

  it("maps function-entry failures to CardBuilderSearchError", async () => {
    const { search } = fixture([card()], true);
    const result = await Effect.runPromise(Effect.either(search.search({ mode: "cards", ruleset: "standard", text: "ice" })));
    expect(result._tag).toBe("Left");
    if (result._tag === "Left") expect(result.left).toBeInstanceOf(CardBuilderSearchError);
  });
});
