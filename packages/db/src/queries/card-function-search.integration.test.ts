import type { CardRepository, CardSearchQuotaContext, CardSearchQuotaStoreService } from "@pokedojo/logic";
/**
 * Integration test: proves the CardFunctionSearch pipeline fits together over
 * a small in-memory corpus — real `makeEmbeddingIndex` (real cosine), real
 * `makeCardFunctionQueryParser` (real decode), real `makeCardFunctionSearch`
 * (real sparse/fusion/structured) — with only the Vertex HTTP call faked.
 *
 * This is the "does it actually work end-to-end" proof the unit tests (which
 * fake every service) can't provide. No GCP, no network: deterministic.
 */
import type { CardFunctionEntry } from "@pokedojo/types";

import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import type { EmbeddingIndex } from "../embeddings/embedding-index.js";
import type { VertexAiService } from "../llm/vertex.js";
import type { ArchetypeProfileQueries } from "./archetype-profiles.js";
import type { CardFunctionQueryParser } from "./card-function-parser.js";
import type { CardFunctionQueries } from "./card-functions.js";
import type { CardSearch, CardSearchResult } from "./card-search.js";

import { makeEmbeddingIndex } from "../embeddings/embedding-index.js";
import { makeCardFunctionQueryParser } from "./card-function-parser-live.js";
import { makeCardFunctionSearch } from "./card-function-search-live.js";
import { makeStandardCardPool } from "./standard-card-pool.js";

// ---------------------------------------------------------------------------
// Corpus — 4 cards, 4-dim embeddings over [heal, draw, accel, pokemon]
// ---------------------------------------------------------------------------

interface CorpusCard {
  readonly card: CardSearchResult;
  readonly entries: readonly CardFunctionEntry[];
  readonly vector: readonly number[];
}

function entry(fn: CardFunctionEntry["function"]): CardFunctionEntry {
  return {
    confidence: 1,
    function: fn,
    primary: true,
    scope: null,
    source: "item",
    strength: 0.9,
    target: "damage",
  };
}

const CORPUS: readonly CorpusCard[] = [
  {
    card: {
      abilities: null,
      attacks: null,
      category: "trainer",
      dexId: null,
      docId: "HEAL-001",
      effect: "Heal 100 damage from your Active Pokémon.",
      energyType: null,
      evolveFrom: null,
      hp: null,
      image: null,
      liveCode: null,
      localId: null,
      name: "Jumbo Ice Cream",
      rarity: null,
      regulationMark: "H",
      resistances: null,
      retreat: null,
      searchTokens: ["heal", "damage", "active", "pokemon"],
      setId: null,
      setName: "Surging Sparks",
      stage: null,
      subtypes: null,
      suffix: null,
      trainerType: "Item",
      types: null,
      weaknesses: null,
    },
    entries: [entry("heal")],
    vector: [1, 0, 0, 0],
  },
  {
    card: {
      abilities: null,
      attacks: null,
      category: "trainer",
      dexId: null,
      docId: "HEAL-002",
      effect: "Heal damage from your Pokémon.",
      energyType: null,
      evolveFrom: null,
      hp: null,
      image: null,
      liveCode: null,
      localId: null,
      name: "Wally's",
      rarity: null,
      regulationMark: "H",
      resistances: null,
      retreat: null,
      searchTokens: ["heal", "damage"],
      setId: null,
      setName: "Surging Sparks",
      stage: null,
      subtypes: null,
      suffix: null,
      trainerType: "Supporter",
      types: null,
      weaknesses: null,
    },
    entries: [entry("heal")],
    vector: [0.7, 0, 0, 0.7],
  },
  {
    card: {
      abilities: null,
      attacks: null,
      category: "pokemon",
      dexId: null,
      docId: "DRAW-001",
      effect: "Draw 3 cards.",
      energyType: null,
      evolveFrom: null,
      hp: 70,
      image: null,
      liveCode: null,
      localId: null,
      name: "Dudunsparce",
      rarity: null,
      regulationMark: "H",
      resistances: null,
      retreat: 1,
      searchTokens: ["draw", "3"],
      setId: null,
      setName: "Paldea Evolved",
      stage: "basic",
      subtypes: null,
      suffix: null,
      trainerType: null,
      types: ["colorless"],
      weaknesses: null,
    },
    entries: [entry("draw")],
    vector: [0, 1, 0, 0],
  },
  {
    card: {
      abilities: null,
      attacks: null,
      category: "trainer",
      dexId: null,
      docId: "ACCEL-001",
      effect: "Attach an Energy to your Pokémon.",
      energyType: null,
      evolveFrom: null,
      hp: null,
      image: null,
      liveCode: null,
      localId: null,
      name: "Crispin",
      rarity: null,
      regulationMark: "H",
      resistances: null,
      retreat: null,
      searchTokens: ["energy", "attach"],
      setId: null,
      setName: "Prismatic Evolutions",
      stage: null,
      subtypes: null,
      suffix: null,
      trainerType: "Supporter",
      types: null,
      weaknesses: null,
    },
    entries: [entry("accel")],
    vector: [0, 0, 1, 0],
  },
  {
    card: {
      abilities: null,
      attacks: [{ cost: ["Water"], damage: "30", effect: "Your opponent's Active Pokémon can't retreat during their next turn.", name: "Ice Block" }],
      category: "pokemon",
      dexId: null,
      docId: "LOCK-001",
      effect: null,
      energyType: null,
      evolveFrom: null,
      hp: 90,
      image: null,
      liveCode: null,
      localId: null,
      name: "Water Locker",
      rarity: null,
      regulationMark: "H",
      resistances: null,
      retreat: 2,
      searchTokens: ["retreat", "lock", "water"],
      setId: null,
      setName: "Surging Sparks",
      stage: "basic",
      subtypes: null,
      suffix: null,
      trainerType: null,
      types: ["Water"],
      weaknesses: null,
    },
    entries: [{ confidence: 1, function: "lock", primary: true, scope: null, source: "attack", strength: 0.9, target: "retreat" }],
    vector: [0, 0, 0, 0],
  },
  {
    card: {
      abilities: null,
      attacks: [{ cost: ["Darkness"], damage: "20", effect: "Draw a card.", name: "Shadow Draw" }],
      category: "pokemon",
      dexId: null,
      docId: "DARK-001",
      effect: null,
      energyType: null,
      evolveFrom: null,
      hp: 80,
      image: null,
      liveCode: null,
      localId: null,
      name: "Dark Drawer",
      rarity: null,
      regulationMark: "H",
      resistances: null,
      retreat: 1,
      searchTokens: ["draw", "dark"],
      setId: null,
      setName: "Surging Sparks",
      stage: "basic",
      subtypes: null,
      suffix: null,
      trainerType: null,
      types: ["Darkness"],
      weaknesses: null,
    },
    entries: [{ confidence: 1, function: "draw", primary: true, scope: null, source: "attack", strength: 0.9, target: null }],
    vector: [0, 1, 0, 0],
  },
];

const byId = new Map(CORPUS.map((c) => [c.card.docId, c]));

// ---------------------------------------------------------------------------
// Real index over the corpus embeddings (tiny vectors, real cosine)
// ---------------------------------------------------------------------------

function makeIndex(): EmbeddingIndex {
  const vectors: Record<string, readonly number[]> = {};
  for (const c of CORPUS) vectors[c.card.docId] = c.vector;
  const blob = JSON.stringify({
    dimensions: 4,
    generatedAt: "2026-08-20T00:00:00Z",
    vectors,
    version: 1,
  });
  return makeEmbeddingIndex(() => Effect.succeed(blob));
}

// ---------------------------------------------------------------------------
// Fakes for the deterministic parts (CardSearch, CardFunctionQueries,
// ArchetypeProfileQueries) + a deterministic Vertex (real query vector)
// ---------------------------------------------------------------------------

const CARD_SEARCH: CardSearch = {
  getByDocId: (id) => Effect.succeed(byId.get(id)?.card ?? null),
  getByRef: () => Effect.succeed(null),
  getByRefs: () => Effect.succeed([]),
  listBasicEnergy: () => Effect.succeed([]),
  listStandard: () => Effect.succeed(CORPUS.map((c) => c.card)),
  searchByToken: () => Effect.succeed([]),
  searchByTokens: (tokens) =>
    Effect.succeed(
      CORPUS.filter((c) => tokens.every((t) => c.card.searchTokens.includes(t))).map((c) => c.card),
    ),
};

const CARD_FUNCTIONS: CardFunctionQueries = {
  findByFunction: (fn) =>
    Effect.succeed(
      CORPUS.filter((c) => c.entries.some((e) => e.function === fn)).map((c) => c.card.docId),
    ),
  getForCard: () => Effect.succeed(null),
  getForCards: (ids) => {
    const map = new Map<string, readonly CardFunctionEntry[]>();
    for (const id of ids) {
      const c = byId.get(id);
      if (c) map.set(id, c.entries);
    }
    return Effect.succeed(map);
  },
  listAll: () => Effect.succeed(new Map(CORPUS.map((c) => [c.card.docId, c.entries]))),
  listClassifiedIds: () => Effect.succeed(new Set<string>()),
  listLowConfidence: () => Effect.succeed([]),
};

const PROFILES: ArchetypeProfileQueries = {
  listAll: () =>
    Effect.succeed([
      {
        archetype: "Heal",
        coreCards: [{ avgCopies: 2, category: "trainer", name: "Wally's", weightedInclusion: 0.9 }],
        formatWindow: "2025/2026",
        lastUpdated: "2026-08-20T00:00:00Z",
        parentArchetype: "Heal",
        signatureCards: ["Wally's"],
        totalWeightedLists: 10,
        variableCards: [],
        variantName: "Heal",
      },
    ]),
};

// Deterministic Vertex: a real embedding vector for the query + a fixed parse.
const VERTEX: VertexAiService = {
  embedBatch: () => Effect.succeed([]),
  // The query is pure "heal" → [heal, draw, accel, pokemon] = [1, 0, 0, 0].
  embedText: () => Effect.succeed([1, 0, 0, 0] as const),
  generateContent: () => Effect.succeed(""),
  generateJson: (options) =>
    Effect.succeed(
      options.prompt.includes("retreat lock")
        ? { attributes: {}, freeTextForVector: "retreat lock", functions: [{ function: "lock", target: "retreat" }], tilt: "structured" }
        : options.prompt.includes("dark pokemon")
          ? { attributes: { type: "dark" }, freeTextForVector: "draw", functions: [{ function: "draw" }], tilt: "structured" }
          : { attributes: {}, freeTextForVector: "heal", functions: [{ function: "heal" }], tilt: "structured" },
    ),
};

// ---------------------------------------------------------------------------
// Real parser (real decode + verb filtering) + real search
// ---------------------------------------------------------------------------

const PARSER: CardFunctionQueryParser = makeCardFunctionQueryParser(VERTEX);

const REPOSITORY: CardRepository = {
  getAllSets: () => Effect.die("not used"),
  getAllStandardCardNames: () => Effect.succeed(["Jumbo Ice Cream", "Wally's", "Dudunsparce", "Crispin", "Water Locker", "Dark Drawer"]),
  getCard: () => Effect.die("not used"),
  getCardsByName: () => Effect.die("not used"),
  getSetByLiveCode: () => Effect.die("not used"),
  getStandardPrintsByName: () => Effect.die("not used"),
};

const QUOTA: CardSearchQuotaStoreService = { consume: () => Effect.void };
const CTX: CardSearchQuotaContext = { ip: "203.0.113.9", now: Date.UTC(2026, 9, 12, 14, 30), uid: "uid-1" };

function makeSearch() {
  return makeCardFunctionSearch({
    cards: CARD_SEARCH,
    functions: CARD_FUNCTIONS,
    index: makeIndex(),
    parser: PARSER,
    pool: makeStandardCardPool({ cards: CARD_SEARCH, repository: REPOSITORY }),
    profiles: PROFILES,
    quota: QUOTA,
    vertex: VERTEX,
  });
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("CardFunctionSearch (integration)", () => {
  it("returns only cards matching the parsed function, ranked by fused score", async () => {
    const search = makeSearch();
    const { results } = await Effect.runPromise(search.search({ ruleset: "standard", text: "what heals a big ex" }, CTX));

    // Structured hard-filter: only the two heal cards survive.
    expect(results.map((r) => r.cardId).sort()).toEqual(["HEAL-001", "HEAL-002"]);

    // Both match "heal" equally (structured tilt makes the function match
    // dominant), so the play-rate tie-break surfaces Wally's (90% played) above
    // Jumbo Ice Cream (0% played).
    expect(results[0]?.cardId).toBe("HEAL-002");
    expect(results[0]?.matchedEntries.map((e) => e.function)).toContain("heal");
  });

  it("attaches usage archetype info to member cards when requested", async () => {
    const search = makeSearch();
    const { results } = await Effect.runPromise(
      search.search({ ruleset: "standard", text: "what heals a big ex", usageArchetype: "Heal" }, CTX),
    );

    const wallys = results.find((r) => r.cardId === "HEAL-002");
    const iceCream = results.find((r) => r.cardId === "HEAL-001");

    expect(wallys?.matchedArchetypes).toEqual([{ archetype: "Heal", inclusion: 0.9 }]);
    expect(iceCream?.matchedArchetypes).toEqual([]);
  });

  it("filters by an explicit facet", async () => {
    const search = makeSearch();
    const { results, totalMatching } = await Effect.runPromise(
      search.search(
        {
          facets: { category: new Set(["energy"]), functions: new Set([{ function: "heal" }]) },
          ruleset: "standard",
        },
        CTX,
      ),
    );

    // Both heal cards are trainers, not energy — the facet drops them.
    expect(results).toHaveLength(0);
    expect(totalMatching).toBe(0);
  });

  it('surfaces a water-energy attack card for "water energy attack with retreat lock"', async () => {
    const search = makeSearch();
    const { results } = await Effect.runPromise(
      search.search({ ruleset: "standard", text: "water energy attack with retreat lock" }, CTX),
    );

    expect(results.map((r) => r.cardId)).toContain("LOCK-001");
  });

  it('surfaces a darkness-type draw card for "dark pokemon with draw"', async () => {
    const search = makeSearch();
    const { results } = await Effect.runPromise(
      search.search({ ruleset: "standard", text: "dark pokemon with draw" }, CTX),
    );

    expect(results.map((r) => r.cardId)).toContain("DARK-001");
    expect(results.map((r) => r.cardId)).not.toContain("DRAW-001");
  });
});
