import type { CardFunctionEntry } from "@pokedojo/types";
import type { Layer } from "effect";

import { Effect } from "effect";
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

import type { CardFunctionQueries } from "./card-functions.js";
import type { CardSearchResult } from "./card-search.js";
import type { StandardCardPoolService } from "./standard-card-pool.js";

import { CardBuilderSearch, CardBuilderSearchError, CardBuilderSearchLive, makeCardBuilderSearch } from "./card-builder-search.js";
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

const ULTRA_BALL = card({
  docId: "asc-264",
  liveCode: "ASC",
  localId: "264",
  name: "Ultra Ball",
  regulationMark: "I",
  searchTokens: ["ultra", "ball"],
  setId: "asc",
  setName: "Ascended Heroes",
  trainerType: "Item",
});

const PROFESSORS_RESEARCH = card({
  docId: "sv08-122",
  liveCode: "SVI",
  localId: "122",
  name: "Professor's Research",
  regulationMark: "I",
  searchTokens: ["professor", "research"],
  setId: "sv08",
  setName: "Scarlet & Violet",
  trainerType: "Supporter",
});

function fixture(poolCards: readonly CardSearchResult[] = [card(), GRASS, PROMO], failListAll = false) {
  const calls = { listAll: 0, pool: 0 };
  const nowRef = { value: 1_000_000 };
  const pool: StandardCardPoolService = {
    get: (options) =>
      Effect.sync(() => {
        calls.pool++;
        expect(options).toEqual({ includeBasicEnergy: true, ruleset: "standard" });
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
  const search = makeCardBuilderSearch({ functions, now: () => nowRef.value, pool });
  return { calls, nowRef, search };
}

describe("CardBuilderSearch cards mode", () => {
  it("matches literal printing queries and returns printing info, entries, and literal match shape", async () => {
    const { calls, search } = fixture();
    const result = await Effect.runPromise(search.search({ ruleset: "standard", text: "SSP 76" }));
    expect(calls.listAll).toBe(1);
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
    expect(result.matchKind).toBe("literal");
    expect(result.didYouMean).toEqual([]);
  });

  it("includes null-mark basic Energy, disables no-digit printings with reason, and applies clicked facets only", async () => {
    const { calls, search } = fixture();
    const energy = await Effect.runPromise(
      search.search({ facets: { regulationMark: new Set(["h"]) }, ruleset: "standard", text: "grass" }),
    );
    expect(energy.results.map((r) => r.cardId)).toEqual(["mee-001"]);
    expect(energy.results[0]?.printing.addable).toBe(true);

    const promo = await Effect.runPromise(search.search({ ruleset: "standard", text: "promo" }));
    expect(promo.results[0]?.printing).toMatchObject({
      addable: false,
      collectorNumber: "PR-SW",
      liveCode: "SWSHP",
      unaddableReason: "unsupported-collector-number",
    });
    expect(calls.listAll).toBe(1);
  });

  it("applies function facet filters from clicked facets", async () => {
    const { search } = fixture();
    const heal = await Effect.runPromise(
      search.search({
        facets: { functions: new Set([{ function: "heal" }]) },
        ruleset: "standard",
        text: "",
      }),
    );
    expect(heal.results.map((r) => r.cardId)).toEqual(["sv08-076"]);
  });

  it("rejects non-standard rulesets with RulesetNotPopulatedError", async () => {
    const { search } = fixture();
    const result = await Effect.runPromise(Effect.either(search.search({ ruleset: "expanded", text: "x" })));
    expect(result._tag).toBe("Left");
    if (result._tag === "Left") expect(result.left._tag).toBe("RulesetNotPopulatedError");
  });
});

describe("CardBuilderSearch near matches", () => {
  it("falls back to near matches with did-you-mean names only when strict matches are zero", async () => {
    const { search } = fixture([ULTRA_BALL, PROFESSORS_RESEARCH, card({ name: "Jumbo Ice Cream" })]);
    const ultra = await Effect.runPromise(search.search({ ruleset: "standard", text: "ultrra ball" }));
    expect(ultra.results.map((r) => r.cardId)).toEqual(["asc-264"]);
    expect(ultra.matchKind).toBe("near");
    expect(ultra.didYouMean).toEqual(["Ultra Ball"]);

    const professor = await Effect.runPromise(search.search({ ruleset: "standard", text: "profesor research" }));
    expect(professor.results.map((r) => r.cardId)).toEqual(["sv08-122"]);
    expect(professor.matchKind).toBe("near");
    expect(professor.didYouMean).toEqual(["Professor's Research"]);
  });

  it("never mixes near matches into a strict result set", async () => {
    const { search } = fixture([
      ULTRA_BALL,
      card({ docId: "near-only", name: "Ultrra Ball", searchTokens: ["ultrra", "ball"] }),
    ]);
    const strict = await Effect.runPromise(search.search({ ruleset: "standard", text: "ultra" }));
    expect(strict.results.map((r) => r.cardId)).toEqual(["asc-264"]);
    expect(strict.matchKind).toBe("literal");
    expect(strict.didYouMean).toEqual([]);
  });

  it("applies facets before near matching and returns empty literal results when none qualify", async () => {
    const { search } = fixture([ULTRA_BALL, PROFESSORS_RESEARCH]);
    const energy = await Effect.runPromise(
      search.search({ facets: { category: new Set(["energy"]) }, ruleset: "standard", text: "ultrra ball" }),
    );
    expect(energy.results).toEqual([]);
    expect(energy.totalMatching).toBe(0);
    expect(energy.matchKind).toBe("literal");
    expect(energy.didYouMean).toEqual([]);
  });

  it("orders near results by distance then full printing tie-breakers and pages near results", async () => {
    const nearNewest = card({
      docId: "near-newest",
      liveCode: "DRI",
      localId: "001",
      name: "Aaaaab Ball",
      regulationMark: "H",
      searchTokens: [],
      setId: "sv10",
      setName: "Destined Rivals",
    });
    const nearDocZ = card({
      docId: "near-doc-z",
      liveCode: "SSP",
      localId: "001",
      name: "Aaaaac Ball",
      regulationMark: "I",
      searchTokens: [],
      setId: "sv08",
      setName: "Alpha Set",
    });
    const nearDocA = card({
      docId: "near-doc-a",
      liveCode: "SSP",
      localId: "001",
      name: "Aaaaad Ball",
      regulationMark: "I",
      searchTokens: [],
      setId: "sv08",
      setName: "Alpha Set",
    });
    const nearNameBeta = card({
      docId: "near-beta",
      liveCode: "SSP",
      localId: "001",
      name: "Aaaaae Ball",
      regulationMark: "I",
      searchTokens: [],
      setId: "sv08",
      setName: "Beta Set",
    });
    const nearMarkH = card({
      docId: "near-mark-h",
      liveCode: "SSP",
      localId: "001",
      name: "Aaaaaf Ball",
      regulationMark: "H",
      searchTokens: [],
      setId: "sv08",
      setName: "Alpha Set",
    });
    const nearCollector2 = card({
      docId: "near-collector-2",
      liveCode: "SSP",
      localId: "002",
      name: "Aaaaag Ball",
      regulationMark: "H",
      searchTokens: [],
      setId: "sv08",
      setName: "Alpha Set",
    });
    const nearTwo = card({
      docId: "near-two",
      liveCode: "T1",
      localId: "003",
      name: "Aaaabb Ball",
      regulationMark: "J",
      searchTokens: [],
      setId: "sv08",
      setName: "Surging Sparks",
    });
    const { search } = fixture([nearTwo, nearCollector2, nearMarkH, nearNameBeta, nearDocZ, nearDocA, nearNewest]);
    const result = await Effect.runPromise(search.search({ ruleset: "standard", text: "aaaaaa ball" }));
    expect(result.matchKind).toBe("near");
    expect(result.results.map((r) => r.cardId)).toEqual([
      "near-newest",
      "near-doc-a",
      "near-doc-z",
      "near-beta",
      "near-mark-h",
      "near-collector-2",
      "near-two",
    ]);
    expect(result.totalMatching).toBe(7);
    expect(result.didYouMean).toEqual(["Aaaaab Ball", "Aaaaad Ball", "Aaaaac Ball"]);

    const firstPage = await Effect.runPromise(
      search.search({ limit: 1, offset: 0, ruleset: "standard", text: "aaaaaa ball" }),
    );
    expect(firstPage.matchKind).toBe("near");
    expect(firstPage.totalMatching).toBe(7);
    expect(firstPage.results.map((r) => r.cardId)).toEqual(["near-newest"]);
    const middlePage = await Effect.runPromise(
      search.search({ limit: 2, offset: 1, ruleset: "standard", text: "aaaaaa ball" }),
    );
    expect(middlePage.totalMatching).toBe(7);
    expect(middlePage.results.map((r) => r.cardId)).toEqual(["near-doc-a", "near-doc-z"]);
  });
});

describe("CardBuilderSearch cards mode paging and cache", () => {
  it("defaults to 10 rows and slices offset/limit while counting all matches", async () => {
    const cards = [1, 2, 3].map((i) => card({ docId: `sv08-00${i}`, localId: `00${i}`, name: `Card ${i}` }));
    const { search } = fixture(cards);
    deriveCalls.count = 0;
    const limited = await Effect.runPromise(search.search({ limit: 1, ruleset: "standard", text: "" }));
    expect(limited.results).toHaveLength(1);
    expect(limited.totalMatching).toBe(3);
    expect(deriveCalls.count).toBe(1);

    const twelve = Array.from({ length: 12 }, (_, index) =>
      card({ docId: `page-${String(index).padStart(2, "0")}`, localId: String(index + 1), name: `Page ${index}` }),
    );
    const pagedFixture = fixture(twelve);
    const first = await Effect.runPromise(pagedFixture.search.search({ ruleset: "standard", text: "" }));
    expect(first.results).toHaveLength(10);
    expect(first.totalMatching).toBe(12);
    const second = await Effect.runPromise(
      pagedFixture.search.search({ limit: 10, offset: 10, ruleset: "standard", text: "" }),
    );
    expect(second.results).toHaveLength(2);
    expect(second.totalMatching).toBe(12);
    const beyond = await Effect.runPromise(
      pagedFixture.search.search({ limit: 10, offset: 12, ruleset: "standard", text: "" }),
    );
    expect(beyond.results).toEqual([]);
    expect(beyond.totalMatching).toBe(12);
  });

  it("caches function entries for the TTL then refreshes", async () => {
    const { calls, nowRef, search } = fixture([ULTRA_BALL]);
    await Effect.runPromise(search.search({ ruleset: "standard", text: "ultra" }));
    await Effect.runPromise(search.search({ ruleset: "standard", text: "ultra" }));
    expect(calls.listAll).toBe(1);
    nowRef.value += STANDARD_POOL_TTL_MS + 1;
    await Effect.runPromise(search.search({ ruleset: "standard", text: "ultra" }));
    expect(calls.listAll).toBe(2);
  });

  it("maps function-entry failures to CardBuilderSearchError", async () => {
    const { search } = fixture([card()], true);
    const result = await Effect.runPromise(Effect.either(search.search({ ruleset: "standard", text: "ice" })));
    expect(result._tag).toBe("Left");
    if (result._tag === "Left") expect(result.left).toBeInstanceOf(CardBuilderSearchError);
  });

  it("provides a builder-only layer with no CardFunctionSearch dependency", () => {
    const live: Layer.Layer<CardBuilderSearch, unknown, never> = CardBuilderSearchLive;
    expect(live).toBeDefined();
  });

  it("does not statically import the function search or LLM module graph", () => {
    const source = readFileSync(new URL("./card-builder-search.ts", import.meta.url), "utf8");
    expect(source).not.toContain("card-function-search-live");
    expect(source).not.toContain("CardFunctionSearch");
  });
});
