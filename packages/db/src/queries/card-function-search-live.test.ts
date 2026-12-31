import type { CardFunctionEntry } from "@pokedojo/types";

import {
  CardRepository,
  type CardSearchQuotaContext,
  CardSearchQuotaExceededError,
  CardSearchQuotaStore,
  CardSearchQuotaStoreError,
  type CardSearchQuotaStoreService,
  type FacetSpec,
} from "@pokedojo/logic";
import { Effect, Layer, Logger, LogLevel } from "effect";
import { describe, expect, it } from "vitest";

import { EmbeddingIndex, EmbeddingIndexError } from "../embeddings/embedding-index.js";
import { VertexAiError, VertexAiService } from "../llm/vertex.js";
import { type ArchetypeProfileDoc, ArchetypeProfileQueries } from "./archetype-profiles.js";
import { CardFunctionParseError, CardFunctionQueryParser } from "./card-function-parser.js";
import {
  type CardFunctionSearchDeps,
  CardFunctionSearchLayer,
  CardFunctionSearchLive,
  computePlayRates,
  makeCardFunctionSearch,
  toCardFace,
} from "./card-function-search-live.js";
import { CardFunctionSearch } from "./card-function-search.js";
import { CardFunctionQueries } from "./card-functions.js";
import { CardSearch, type CardSearchResult } from "./card-search.js";
import { makeStandardCardPool, StandardCardPool } from "./standard-card-pool.js";

const HEAL_ENTRY: CardFunctionEntry = {
  confidence: 0.85,
  function: "heal",
  primary: true,
  scope: null,
  source: "supporter",
  strength: 0.9,
  target: "damage",
};

const HEAL_CARD: CardSearchResult = {
  abilities: null, attacks: null, category: "Trainer", dexId: null, docId: "SSP-076",
  effect: "Heal 100 damage from your Active Pokémon.", energyType: null, evolveFrom: null,
  hp: null, image: null, liveCode: null, localId: null, name: "Jumbo Ice Cream", rarity: null, regulationMark: "H",
  resistances: null, retreat: null, searchTokens: ["heal", "100", "damage", "active", "pokemon"],
  setId: null, setName: "Surging Sparks", stage: null, subtypes: null, suffix: null, trainerType: "Item",
  types: null, weaknesses: null,
};

const ATTACKER_CARD: CardSearchResult = {
  ...HEAL_CARD,
  category: "Pokemon",
  docId: "SSP-200",
  effect: null,
  hp: 120,
  name: "Random Attacker",
  searchTokens: ["random", "attacker"],
  stage: "Basic",
  trainerType: null,
  types: ["Fire"],
};

const HEAL_FACETS: FacetSpec = { functions: new Set([{ function: "heal" }]) };

const PROFILES: ArchetypeProfileQueries = { listAll: () => Effect.succeed([]) };

const VERTEX: VertexAiService = {
  embedBatch: () => Effect.succeed([]),
  embedText: () => Effect.succeed([1, 0, 0]),
  generateContent: () => Effect.succeed(""),
  generateJson: () => Effect.succeed({}),
};

interface Fixture {
  readonly calls: { embed: number; listAll: number; listStandard: number; parse: number; quota: number };
  readonly deps: CardFunctionSearchDeps;
  readonly quotaCalls: readonly CardSearchQuotaContext[];
}

interface FixtureOptions {
  readonly basicEnergy?: readonly CardSearchResult[];
  readonly dense?: readonly { readonly cardId: string; readonly score: number }[];
  readonly entries?: ReadonlyMap<string, readonly CardFunctionEntry[]>;
  readonly legalNames?: readonly string[];
  readonly parsed?: { readonly facets: FacetSpec; readonly freeTextForVector: string; readonly tilt: "dense" | "none" | "sparse" | "structured" };
  readonly pool?: readonly CardSearchResult[];
  readonly profiles?: readonly ArchetypeProfileDoc[];
  readonly quotaConsume?: CardSearchQuotaStoreService["consume"];
  readonly sparse?: readonly CardSearchResult[];
}

const CTX: CardSearchQuotaContext = { ip: "203.0.113.9", now: Date.UTC(2026, 9, 12, 14, 30), uid: "uid-1" };

function fixture(opts: FixtureOptions = {}): Fixture {
  const pool = opts.pool ?? [HEAL_CARD, ATTACKER_CARD];
  const entries = opts.entries ?? new Map([["SSP-076", [HEAL_ENTRY]]]);
  const legalNames = opts.legalNames ?? pool.map((c) => c.name);
  const calls = { embed: 0, listAll: 0, listStandard: 0, parse: 0, quota: 0 };
  const quotaCalls: CardSearchQuotaContext[] = [];
  const quota: CardSearchQuotaStoreService = {
    consume: (context) => {
      calls.quota++;
      quotaCalls.push(context);
      return opts.quotaConsume ? opts.quotaConsume(context) : Effect.void;
    },
  };

  const cards: CardSearch = {
    getByDocId: (id) => Effect.succeed(pool.find((c) => c.docId === id) ?? null),
    getByRef: () => Effect.succeed(null),
    getByRefs: () => Effect.succeed([]),
    listBasicEnergy: () => Effect.succeed([...(opts.basicEnergy ?? [])]),
    listStandard: () => Effect.sync(() => { calls.listStandard++; return [...pool]; }),
    searchByToken: () => Effect.succeed([]),
    searchByTokens: () => Effect.succeed([...(opts.sparse ?? [HEAL_CARD])]),
  };
  const functions: CardFunctionQueries = {
    findByFunction: () => Effect.succeed([]),
    getForCard: () => Effect.succeed(null),
    getForCards: () => Effect.succeed(new Map()),
    listAll: () => Effect.sync(() => { calls.listAll++; return entries; }),
    listClassifiedIds: () => Effect.succeed(new Set<string>()),
    listLowConfidence: () => Effect.succeed([]),
  };
  const index: EmbeddingIndex = {
    getVector: () => Effect.succeed(null),
    search: () => Effect.succeed(opts.dense ?? [{ cardId: "SSP-200", score: 0.9 }, { cardId: "SSP-076", score: 0.6 }]),
    searchWithin: () => Effect.succeed([]),
    size: () => Effect.succeed(2),
  };
  const parser: CardFunctionQueryParser = {
    parse: () => Effect.sync(() => {
      calls.parse++;
      return opts.parsed ?? { facets: HEAL_FACETS, freeTextForVector: "heal damage", tilt: "structured" };
    }),
  };
  const vertex: VertexAiService = {
    ...VERTEX,
    embedText: () => Effect.sync(() => { calls.embed++; return [1, 0, 0]; }),
  };
  const repository: CardRepository = {
    getAllSets: () => Effect.die("not used"),
    getAllStandardCardNames: () => Effect.succeed(legalNames),
    getCard: () => Effect.die("not used"),
    getCardsByName: () => Effect.die("not used"),
    getSetByLiveCode: () => Effect.die("not used"),
    getStandardPrintsByName: () => Effect.die("not used"),
  };
  const profiles: ArchetypeProfileQueries = { listAll: () => Effect.succeed(opts.profiles ?? []) };

  const poolService = makeStandardCardPool({ cards, repository });
  return { calls, deps: { cards, functions, index, parser, pool: poolService, profiles, quota, vertex }, quotaCalls };
}

const run = (
  deps: CardFunctionSearchDeps,
  query: Parameters<CardFunctionSearch["search"]>[0],
  context: CardSearchQuotaContext = CTX,
) => Effect.runPromise(makeCardFunctionSearch(deps).search(query, context));

describe("CardFunctionSearch", () => {
  it("fails with RulesetNotPopulatedError for a ruleset without a pool", async () => {
    const { deps } = fixture();
    const result = await Effect.runPromise(
      Effect.either(makeCardFunctionSearch(deps).search({ ruleset: "expanded", text: "heal" }, CTX)),
    );
    expect(result).toMatchObject({
      _tag: "Left",
      left: { _tag: "RulesetNotPopulatedError", ruleset: "expanded" },
    });
  });

  it("ranks the structured function match and drops the dense-only card when a function facet is active", async () => {
    const { deps } = fixture();
    const { results, totalMatching } = await run(deps, { ruleset: "standard", text: "what heals damage" });

    expect(results.map((r) => r.cardId)).toEqual(["SSP-076"]);
    expect(results[0]?.matchedEntries.map((e) => e.function)).toContain("heal");
    expect(totalMatching).toBe(1);
  });

  it("returns the query's facets so the caller can materialize them", async () => {
    const { deps } = fixture();
    const { textFacets } = await run(deps, { ruleset: "standard", text: "what heals damage" });
    expect([...(textFacets.functions ?? [])]).toEqual([{ function: "heal" }]);
  });

  it("filters by category, stage and type case-insensitively against stored card data", async () => {
    const { deps } = fixture({ parsed: { facets: {}, freeTextForVector: "x", tilt: "none" } });
    const none = await run(deps, { facets: { category: new Set(["energy"]) }, ruleset: "standard" });
    expect(none.results).toHaveLength(0);
    expect(none.totalMatching).toBe(0);

    const hit = await run(deps, {
      facets: { category: new Set(["pokemon"]), stage: new Set(["basic"]), type: new Set(["fire"]) },
      ruleset: "standard",
    });
    expect(hit.results.map((r) => r.cardId)).toEqual(["SSP-200"]);
  });

  it("filters attack energy cost independently from the Pokémon's own type", async () => {
    const card = { ...ATTACKER_CARD, attacks: [{ cost: ["Water", "Colorless"], name: "Splash" }], types: ["Water"] };
    const { deps } = fixture({ pool: [card] });
    const byWaterCost = await run(deps, { facets: { attackEnergy: new Set(["water"]) }, ruleset: "standard" });
    const byFireCost = await run(deps, { facets: { attackEnergy: new Set(["fire"]) }, ruleset: "standard" });
    const byType = await run(deps, { facets: { type: new Set(["water"]) }, ruleset: "standard" });
    expect(byWaterCost.results).toHaveLength(1);
    expect(byFireCost.results).toHaveLength(0);
    expect(byType.results).toHaveLength(1);
  });

  it("answers a facet-only query from the pool without calling the parser or embedder", async () => {
    const { calls, deps } = fixture();
    const { results } = await run(deps, { facets: { type: new Set(["fire"]) }, ruleset: "standard" });
    expect(results.map((r) => r.name)).toEqual(["Random Attacker"]);
    expect(calls.parse).toBe(0);
    expect(calls.embed).toBe(0);
  });

  it("orders facet-only results by play rate, then newest printing, then name", async () => {
    const a = { ...ATTACKER_CARD, docId: "A", name: "Alpha", regulationMark: "H" };
    const b = { ...ATTACKER_CARD, docId: "B", name: "Beta", regulationMark: "I" };
    const c = { ...ATTACKER_CARD, docId: "C", name: "Charlie", regulationMark: "H" };
    const { deps } = fixture({
      pool: [a, b, c],
      profiles: [makeProfile({
        coreCards: [{ avgCopies: 4, category: "pokemon", name: "Charlie", weightedInclusion: 0.9 }],
      })],
    });
    const { results } = await run(deps, { facets: { type: new Set(["fire"]) }, ruleset: "standard" });
    expect(results.map((r) => r.name)).toEqual(["Charlie", "Beta", "Alpha"]);
  });

  it("returns every facet match even when none are in the dense/sparse top-k (no under-fill)", async () => {
    const fire = (i: number) => ({ ...ATTACKER_CARD, docId: `F-${i}`, name: `Fire ${i}`, searchTokens: [] });
    const { deps } = fixture({
      dense: [{ cardId: "SSP-076", score: 0.9 }],
      parsed: { facets: { type: new Set(["fire"]) }, freeTextForVector: "burn", tilt: "none" },
      pool: [HEAL_CARD, fire(1), fire(2), fire(3)],
      sparse: [HEAL_CARD],
    });
    const { results, totalMatching } = await run(deps, { ruleset: "standard", text: "fire pokemon burn" });
    expect(totalMatching).toBe(3);
    expect(results.map((r) => r.name).sort()).toEqual(["Fire 1", "Fire 2", "Fire 3"]);
  });

  it("ranks a dense-retrieved facet match above a pool-only facet match", async () => {
    const seen = { ...ATTACKER_CARD, docId: "SEEN", name: "Seen Fire", searchTokens: [] };
    const unseen = { ...ATTACKER_CARD, docId: "UNSEEN", name: "Unseen Fire", searchTokens: [] };
    const { deps } = fixture({
      dense: [{ cardId: "SEEN", score: 0.5 }],
      parsed: { facets: { type: new Set(["fire"]) }, freeTextForVector: "burn", tilt: "none" },
      pool: [unseen, seen],
      sparse: [],
    });
    const { results } = await run(deps, { ruleset: "standard", text: "fire burn" });
    expect(results.map((r) => r.cardId)).toEqual(["SEEN", "UNSEEN"]);
  });

  it("refreshes the pool and classification caches after the TTL", async () => {
    const { calls, deps } = fixture();
    const search = makeCardFunctionSearch(deps);
    const realNow = Date.now;
    let now = 1_000_000;
    Date.now = () => now;
    await Effect.runPromise(search.search({ facets: { type: new Set(["fire"]) }, ruleset: "standard" }, CTX));
    now += 61 * 60 * 1000;
    await Effect.runPromise(search.search({ facets: { type: new Set(["fire"]) }, ruleset: "standard" }, CTX));
    Date.now = realNow;
    expect(calls.listStandard).toBe(2);
    expect(calls.listAll).toBe(2);
  });

  it("keeps the bounded retrieve-then-score window for an unfiltered text query", async () => {
    const { deps } = fixture({ parsed: { facets: {}, freeTextForVector: "heal damage", tilt: "none" } });
    const { results } = await run(deps, { ruleset: "standard", text: "heal damage" });
    expect(results.map((r) => r.cardId).sort()).toEqual(["SSP-076", "SSP-200"]);
  });

  it("caches the legal pool and classification map across queries", async () => {
    const { calls, deps } = fixture();
    const search = makeCardFunctionSearch(deps);
    await Effect.runPromise(search.search({ facets: { type: new Set(["fire"]) }, ruleset: "standard" }, CTX));
    await Effect.runPromise(search.search({ facets: { type: new Set(["water"]) }, ruleset: "standard" }, CTX));
    expect(calls.listStandard).toBe(1);
    expect(calls.listAll).toBe(1);
  });

  it("excludes names without a legal printing and pre-H printings of legal names", async () => {
    const old = { ...ATTACKER_CARD, docId: "OLD", name: "Random Attacker", regulationMark: "G" };
    const rogue = { ...ATTACKER_CARD, docId: "ROGUE", name: "Rogue" };
    const { deps } = fixture({ legalNames: ["Random Attacker"], pool: [ATTACKER_CARD, old, rogue] });
    const { results } = await run(deps, { facets: { type: new Set(["fire"]) }, ruleset: "standard" });
    expect(results.map((r) => r.cardId)).toEqual(["SSP-200"]);
  });

  it("degrades gracefully when the dense index fails", async () => {
    const { deps } = fixture();
    const index = {
      ...deps.index,
      search: () => Effect.fail(new EmbeddingIndexError({ message: "boom" })),
    };
    const { results } = await run({ ...deps, index }, { ruleset: "standard", text: "what heals damage" });
    expect(results.map((r) => r.cardId)).toEqual(["SSP-076"]);
  });

  it("falls back to query text when the parser returns an empty freeTextForVector", async () => {
    const { calls, deps } = fixture({ parsed: { facets: HEAL_FACETS, freeTextForVector: "", tilt: "none" } });
    const { results } = await run(deps, { ruleset: "standard", text: "heal" });
    expect(results).toHaveLength(1);
    expect(calls.embed).toBe(1);
  });

  it("degrades to sparse+dense with no text facets when the parser fails", async () => {
    const { deps } = fixture();
    const parser: CardFunctionQueryParser = {
      parse: () => Effect.fail(new CardFunctionParseError({ message: "llm down" })),
    };
    const { results, textFacets } = await run({ ...deps, parser }, { ruleset: "standard", text: "heal" });
    expect(textFacets).toEqual({});
    expect(results.length).toBeGreaterThan(0);
  });

  it("breaks equal-relevance ties by play rate (staples above niche)", async () => {
    const a = { ...HEAL_CARD, docId: "A", name: "Niche Heal" };
    const b = { ...HEAL_CARD, docId: "B", name: "Staple Heal" };
    const { deps } = fixture({
      dense: [],
      entries: new Map([["A", [HEAL_ENTRY]], ["B", [HEAL_ENTRY]]]),
      pool: [a, b],
      profiles: [makeProfile({ coreCards: [{ avgCopies: 4, category: "trainer", name: "Staple Heal", weightedInclusion: 0.8 }] })],
      sparse: [],
    });
    const { results } = await run(deps, { ruleset: "standard", text: "heal" });
    expect(results.map((r) => r.name)).toEqual(["Staple Heal", "Niche Heal"]);
    expect(results[0]?.playRate).toBeCloseTo(0.8);
  });

  it("dedupes printings to one result per name and counts totalMatching after dedup", async () => {
    const reprint = { ...HEAL_CARD, docId: "SSP-999", regulationMark: "I", setName: "Newer Set" };
    const { deps } = fixture({
      entries: new Map([["SSP-076", [HEAL_ENTRY]], ["SSP-999", [HEAL_ENTRY]]]),
      pool: [HEAL_CARD, reprint, ATTACKER_CARD],
    });
    const { results, totalMatching } = await run(deps, { limit: 1, ruleset: "standard", text: "heal" });
    expect(results.map((r) => r.cardId)).toEqual(["SSP-999"]);
    expect(totalMatching).toBe(1);
  });

  it("returns every printing in prints mode with printing counts, preserving names-mode dedupe by default", async () => {
    const reprint = { ...HEAL_CARD, docId: "SSP-999", liveCode: "SSP", localId: "999", regulationMark: "I", setName: "Newer Set" };
    const { deps } = fixture({
      entries: new Map([["SSP-076", [HEAL_ENTRY]], ["SSP-999", [HEAL_ENTRY]]]),
      pool: [{ ...HEAL_CARD, liveCode: "SSP", localId: "076" }, reprint, ATTACKER_CARD],
    });
    const prints = await run(deps, { limit: 10, ruleset: "standard", text: "heal", unique: "prints" });
    expect(prints.results.map((r) => r.cardId).sort()).toEqual(["SSP-076", "SSP-999"]);
    expect(prints.totalMatching).toBe(2);
    expect(prints.results[0]?.printing.ref).not.toBeNull();

    const names = await run(deps, { limit: 10, ruleset: "standard", text: "heal" });
    expect(names.results.map((r) => r.cardId)).toEqual(["SSP-999"]);
    expect(names.totalMatching).toBe(1);
  });

  it("orders prints-mode ties with the printing comparator and slices after totalMatching", async () => {
    const c1 = { ...HEAL_CARD, docId: "A", liveCode: "SSP", localId: "001", regulationMark: "H", setId: "sv08", setName: "Surging Sparks" };
    const c2 = { ...HEAL_CARD, docId: "B", liveCode: "SSP", localId: "099", regulationMark: "I", setId: "sv08", setName: "Surging Sparks" };
    const c3 = { ...HEAL_CARD, docId: "C", liveCode: "SSP", localId: "050", regulationMark: "I", setId: "sv08", setName: "Surging Sparks" };
    const { deps } = fixture({
      entries: new Map([["A", [HEAL_ENTRY]], ["B", [HEAL_ENTRY]], ["C", [HEAL_ENTRY]]]),
      parsed: { facets: {}, freeTextForVector: "heal", tilt: "none" },
      pool: [c1, c2, c3],
      sparse: [c1, c2, c3],
    });
    const full = await run(deps, { limit: 10, ruleset: "standard", text: "heal", unique: "prints" });
    expect(full.results.map((r) => r.cardId)).toEqual(["C", "B", "A"]);
    const sliced = await run(deps, { limit: 2, ruleset: "standard", text: "heal", unique: "prints" });
    expect(sliced.results.map((r) => r.cardId)).toEqual(["C", "B"]);
    expect(sliced.totalMatching).toBe(3);
  });

  it("includes basic Energy when the query opts in", async () => {
    const grass = {
      ...HEAL_CARD,
      category: "Energy",
      docId: "MEE-001",
      energyType: "Normal",
      liveCode: "MEE",
      localId: "001",
      name: "Grass Energy",
      regulationMark: null,
      setId: "mee",
      setName: "Mega Evolution Energy",
    };
    const { deps } = fixture({ basicEnergy: [grass], pool: [HEAL_CARD] });
    const { results } = await run(deps, {
      facets: { category: new Set(["energy"]) },
      includeBasicEnergy: true,
      ruleset: "standard",
      unique: "prints",
    });
    expect(results.map((r) => r.name)).toEqual(["Grass Energy"]);
  });

  it("applies limit after counting totalMatching", async () => {
    const pool = [1, 2, 3].map((i) => ({ ...ATTACKER_CARD, docId: `F-${i}`, name: `Fire ${i}` }));
    const { deps } = fixture({ pool });
    const { results, totalMatching } = await run(deps, { facets: { type: new Set(["fire"]) }, limit: 2, ruleset: "standard" });
    expect(results).toHaveLength(2);
    expect(totalMatching).toBe(3);
  });

  describe("function selector targets", () => {
    const lock = (target: null | string): CardFunctionEntry => ({ ...HEAL_ENTRY, function: "lock", target });
    const lockQuery = (target: string) => ({
      facets: { functions: new Set([{ function: "lock" as const, target }]) },
      ruleset: "standard" as const,
    });

    it("does not match a lock entry whose target differs", async () => {
      const { deps } = fixture({ entries: new Map([["SSP-076", [lock("retreat")]]]) });
      expect((await run(deps, lockQuery("item"))).results).toHaveLength(0);
    });

    it("matches a lock entry whose target matches, ignoring case", async () => {
      const { deps } = fixture({ entries: new Map([["SSP-076", [lock("Item")]]]) });
      expect((await run(deps, lockQuery("item"))).results.map((r) => r.cardId)).toEqual(["SSP-076"]);
    });

    it("matches a lock entry with a null target (generic fallback)", async () => {
      const { deps } = fixture({ entries: new Map([["SSP-076", [lock(null)]]]) });
      expect((await run(deps, lockQuery("item"))).results).toHaveLength(1);
    });
  });

  it("yields no structured match for an unclassified candidate (no lazy classification)", async () => {
    const { deps } = fixture({ entries: new Map() });
    const { results } = await run(deps, { ruleset: "standard", text: "what heals damage" });
    expect(results).toHaveLength(0);
  });

  it("caches the parser and embedding across identical queries", async () => {
    const { calls, deps } = fixture();
    const search = makeCardFunctionSearch(deps);
    await Effect.runPromise(search.search({ ruleset: "standard", text: "heal" }, CTX));
    await Effect.runPromise(search.search({ ruleset: "standard", text: "heal" }, CTX));
    expect(calls.parse).toBe(1);
    expect(calls.embed).toBe(1);
    expect(calls.quota).toBe(1);
  });

  it("retries a failed parse on the next query instead of caching the failure", async () => {
    const { deps } = fixture();
    let attempts = 0;
    const parser: CardFunctionQueryParser = {
      parse: () => {
        attempts++;
        return attempts === 1
          ? Effect.fail(new CardFunctionParseError({ message: "flaky" }))
          : Effect.succeed({ facets: HEAL_FACETS, freeTextForVector: "heal", tilt: "structured" });
      },
    };
    const search = makeCardFunctionSearch({ ...deps, parser });
    await Effect.runPromise(search.search({ ruleset: "standard", text: "heal" }, CTX));
    await Effect.runPromise(search.search({ ruleset: "standard", text: "heal" }, CTX));
    expect(attempts).toBe(2);
  });

  it("retries a failed embed on the next query instead of caching the failure", async () => {
    const { deps } = fixture();
    let attempts = 0;
    const vertex: VertexAiService = {
      ...VERTEX,
      embedText: () => {
        attempts++;
        return attempts === 1 ? Effect.fail(new VertexAiError({ message: "flaky" })) : Effect.succeed([1, 0, 0]);
      },
    };
    const search = makeCardFunctionSearch({ ...deps, vertex });
    await Effect.runPromise(search.search({ ruleset: "standard", text: "heal" }, CTX));
    await Effect.runPromise(search.search({ ruleset: "standard", text: "heal" }, CTX));
    expect(attempts).toBe(2);
  });

  it("memoizes the search service across separate provides", async () => {
    const { deps } = fixture();
    const layer = Layer.mergeAll(
      Layer.succeed(CardSearch, deps.cards),
      Layer.succeed(CardFunctionQueries, deps.functions),
      Layer.succeed(EmbeddingIndex, deps.index),
      Layer.succeed(ArchetypeProfileQueries, PROFILES),
      Layer.succeed(CardFunctionQueryParser, deps.parser),
      Layer.succeed(VertexAiService, VERTEX),
      Layer.succeed(StandardCardPool, deps.pool),
      Layer.succeed(CardSearchQuotaStore, deps.quota),
    );
    const live = CardFunctionSearchLayer.pipe(Layer.provide(layer));

    const get = () =>
      Effect.runPromise(
        Effect.gen(function* () {
          return yield* CardFunctionSearch;
        }).pipe(Effect.provide(live)),
      );

    const a = await get();
    const b = await get();

    expect(a).toBe(b);
  });

  it("ships CardFunctionSearchLive with every dependency already provided", () => {
    // RIn = never: callers provide this one Layer and nothing else.
    const wired: Layer.Layer<CardFunctionSearch, unknown, never> = CardFunctionSearchLive;
    expect(Layer.isLayer(wired)).toBe(true);
  });
});

describe("CardFunctionSearch quota charging and redacted logging", () => {
  it("charges once across parser and embed cache misses", async () => {
    const { calls, deps, quotaCalls } = fixture();
    await run(deps, { ruleset: "standard", text: "what heals damage" });
    expect(calls.parse).toBe(1);
    expect(calls.embed).toBe(1);
    expect(calls.quota).toBe(1);
    expect(quotaCalls).toEqual([CTX]);
  });

  it("charges zero on a cache hit after the first search", async () => {
    const { calls, deps } = fixture();
    const search = makeCardFunctionSearch(deps);
    await Effect.runPromise(search.search({ ruleset: "standard", text: "heal" }, CTX));
    await Effect.runPromise(search.search({ ruleset: "standard", text: "heal" }, CTX));
    expect(calls.parse).toBe(1);
    expect(calls.embed).toBe(1);
    expect(calls.quota).toBe(1);
  });

  it("charges again when only the embed misses after cached parsing", async () => {
    const { calls, deps } = fixture();
    let embedAttempts = 0;
    const vertex: VertexAiService = {
      ...VERTEX,
      embedText: () => {
        embedAttempts++;
        return embedAttempts === 1
          ? Effect.fail(new VertexAiError({ message: "flaky" }))
          : Effect.succeed([1, 0, 0]);
      },
    };
    const search = makeCardFunctionSearch({ ...deps, vertex });
    await Effect.runPromise(search.search({ ruleset: "standard", text: "heal" }, CTX));
    await Effect.runPromise(search.search({ ruleset: "standard", text: "heal" }, CTX));
    expect(calls.parse).toBe(1);
    expect(embedAttempts).toBe(2);
    expect(calls.quota).toBe(2);
  });

  it("charges a materialized free-text embed miss once and a facet-only query zero", async () => {
    const { calls, deps } = fixture();
    const search = makeCardFunctionSearch(deps);
    await Effect.runPromise(
      search.search(
        { facetsMaterialized: true, freeTextForVector: "heal damage", ruleset: "standard", text: "heal" },
        CTX,
      ),
    );
    expect(calls.parse).toBe(0);
    expect(calls.embed).toBe(1);
    expect(calls.quota).toBe(1);

    const facetOnly = fixture();
    await Effect.runPromise(
      makeCardFunctionSearch(facetOnly.deps).search({ facets: { type: new Set(["fire"]) }, ruleset: "standard" }, CTX),
    );
    expect(facetOnly.calls.parse).toBe(0);
    expect(facetOnly.calls.embed).toBe(0);
    expect(facetOnly.calls.quota).toBe(0);
  });

  it("propagates a uid limit before parser and embed calls", async () => {
    const { calls, deps, quotaCalls } = fixture({
      quotaConsume: () =>
        Effect.fail(new CardSearchQuotaExceededError({ bucket: "uid", retryAfterSeconds: 1800 })),
    });
    const result = await Effect.runPromise(
      Effect.either(makeCardFunctionSearch(deps).search({ ruleset: "standard", text: "heal" }, CTX)),
    );
    expect(result).toMatchObject({
      _tag: "Left",
      left: { _tag: "CardSearchQuotaExceededError", bucket: "uid", retryAfterSeconds: 1800 },
    });
    expect(quotaCalls).toEqual([CTX]);
    expect(calls.parse).toBe(0);
    expect(calls.embed).toBe(0);
  });

  it("propagates an ip limit before a materialized embed call", async () => {
    const { calls, deps } = fixture({
      quotaConsume: () =>
        Effect.fail(new CardSearchQuotaExceededError({ bucket: "ip", retryAfterSeconds: 900 })),
    });
    const result = await Effect.runPromise(
      Effect.either(
        makeCardFunctionSearch(deps).search(
          { facetsMaterialized: true, freeTextForVector: "heal damage", ruleset: "standard" },
          CTX,
        ),
      ),
    );
    expect(result).toMatchObject({
      _tag: "Left",
      left: { _tag: "CardSearchQuotaExceededError", bucket: "ip", retryAfterSeconds: 900 },
    });
    expect(calls.parse).toBe(0);
    expect(calls.embed).toBe(0);
  });

  it("propagates quota store failure before parser and embed calls", async () => {
    const failure = () => Effect.fail(new CardSearchQuotaStoreError({ message: "quota down" }));

    const parserCase = fixture({ quotaConsume: failure });
    const parserResult = await Effect.runPromise(
      Effect.either(makeCardFunctionSearch(parserCase.deps).search({ ruleset: "standard", text: "heal" }, CTX)),
    );
    expect(parserResult).toMatchObject({
      _tag: "Left",
      left: { _tag: "CardSearchQuotaStoreError", message: "quota down" },
    });
    expect(parserCase.calls.parse).toBe(0);
    expect(parserCase.calls.embed).toBe(0);

    const embedCase = fixture({ quotaConsume: failure });
    const embedResult = await Effect.runPromise(
      Effect.either(
        makeCardFunctionSearch(embedCase.deps).search(
          { facetsMaterialized: true, freeTextForVector: "heal damage", ruleset: "standard" },
          CTX,
        ),
      ),
    );
    expect(embedResult).toMatchObject({
      _tag: "Left",
      left: { _tag: "CardSearchQuotaStoreError", message: "quota down" },
    });
    expect(embedCase.calls.parse).toBe(0);
    expect(embedCase.calls.embed).toBe(0);
  });

  it("keeps provider parser fallback after consuming a unit", async () => {
    const { calls, deps } = fixture();
    const parser: CardFunctionQueryParser = {
      parse: () => Effect.fail(new CardFunctionParseError({ message: "llm down" })),
    };
    const result = await run({ ...deps, parser }, { ruleset: "standard", text: "heal" });
    expect(result.textFacets).toEqual({});
    expect(calls.quota).toBe(1);
  });

  it("keeps provider embed fallback after consuming a unit", async () => {
    const { calls, deps } = fixture();
    const vertex: VertexAiService = {
      ...VERTEX,
      embedText: () => Effect.fail(new VertexAiError({ message: "embed down" })),
    };
    const result = await run({ ...deps, vertex }, { ruleset: "standard", text: "heal" });
    expect(result.results.length).toBeGreaterThan(0);
    expect(calls.quota).toBe(1);
  });

  it("redacts free text from Card Search debug logs", async () => {
    const logs: string[] = [];
    const captureLogger = Logger.make(({ logLevel, message }) => {
      if (logLevel._tag === "Debug" || logLevel._tag === "Info" || logLevel._tag === "Warning" || logLevel._tag === "Error") {
        logs.push(String(message));
      }
    });
    const { deps } = fixture({
      parsed: { facets: {}, freeTextForVector: "secret query", tilt: "none" },
    });
    await Effect.runPromise(
      makeCardFunctionSearch(deps)
        .search({ ruleset: "standard", text: "secret query" }, CTX)
        .pipe(
          Logger.withMinimumLogLevel(LogLevel.Debug),
          Effect.provide(Logger.replace(Logger.defaultLogger, captureLogger)),
        ),
    );
    const parsedLog = logs.find((line) => line.includes("cardSearch parsed"));
    expect(parsedLog).toContain("tokens=2");
    expect(logs.join("\n")).not.toContain("secret query");
    expect(logs.join("\n")).not.toContain("freeText=");
  });
});

function makeProfile(overrides: Partial<ArchetypeProfileDoc> = {}): ArchetypeProfileDoc {
  return {
    archetype: "Heal",
    coreCards: [],
    formatWindow: "2025/2026",
    lastUpdated: "2026-08-20T00:00:00Z",
    parentArchetype: "Heal",
    signatureCards: [],
    totalWeightedLists: 10,
    variableCards: [],
    variantName: "Heal",
    ...overrides,
  };
}

describe("computePlayRates", () => {
  it("weights inclusion by list count across profiles", () => {
    const profiles = [
      makeProfile({
        archetype: "A",
        coreCards: [{ avgCopies: 4, category: "pokemon", name: "Pikachu", weightedInclusion: 0.5 }],
        totalWeightedLists: 10,
        variableCards: [{ avgCopies: 2, inclusion: 0.2, name: "Switch" }],
      }),
      makeProfile({
        archetype: "B",
        coreCards: [{ avgCopies: 4, category: "pokemon", name: "Pikachu", weightedInclusion: 0.9 }],
        totalWeightedLists: 10,
      }),
    ];

    const rates = computePlayRates(profiles);

    // totalWeight = 20; Pikachu: 0.5*10 + 0.9*10 = 14 → 0.7; Switch: 0.2*10 = 2 → 0.1
    expect(rates.get("Pikachu")).toBeCloseTo(0.7);
    expect(rates.get("Switch")).toBeCloseTo(0.1);
  });

  it("returns an empty map when there is no weighted list volume", () => {
    const profiles = [
      makeProfile({
        coreCards: [{ avgCopies: 4, category: "pokemon", name: "Pikachu", weightedInclusion: 0.5 }],
        totalWeightedLists: 0,
      }),
    ];

    expect(computePlayRates(profiles).size).toBe(0);
    expect(computePlayRates([]).size).toBe(0);
  });
});

describe("toCardFace", () => {
  it("projects the physical card fields including image, resistances, and name", () => {
    const face = toCardFace({
      ...HEAL_CARD,
      image: "https://assets.tcgdex.net/en/sv/sv08/076",
      localId: "076",
      rarity: "Double Rare",
      resistances: [{ type: "Water", value: "-30" }],
      setId: "sv08",
      subtypes: ["ex"],
    });

    expect(face.name).toBe("Jumbo Ice Cream");
    expect(face.image).toBe("https://assets.tcgdex.net/en/sv/sv08/076");
    expect(face.localId).toBe("076");
    expect(face.rarity).toBe("Double Rare");
    expect(face.regulationMark).toBe("H");
    expect(face.setId).toBe("sv08");
    expect(face.subtypes).toEqual(["ex"]);
    expect(face.resistances).toEqual([{ type: "Water", value: "-30" }]);
    expect(face.weaknesses).toBeNull();
  });
});
