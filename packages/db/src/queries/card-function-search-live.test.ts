import type { CardFunctionEntry } from "@pokedojo/types";

import { CardRepository } from "@pokedojo/logic";
import { Effect, Layer } from "effect";
import { describe, expect, it } from "vitest";

import { EmbeddingIndex, EmbeddingIndexError } from "../embeddings/embedding-index.js";
import { VertexAiError, VertexAiService } from "../llm/vertex.js";
import { type ArchetypeProfileDoc, ArchetypeProfileQueries } from "./archetype-profiles.js";
import { CardFunctionParseError, CardFunctionQueryParser } from "./card-function-parser.js";
import {
  CardFunctionSearchLayer,
  CardFunctionSearchLive,
  computePlayRates,
  makeCardFunctionSearch,
  toCardFace,
} from "./card-function-search-live.js";
import { CardFunctionSearch } from "./card-function-search.js";
import { CardFunctionQueries } from "./card-functions.js";
import { CardSearch } from "./card-search.js";

const HEAL_ENTRY: CardFunctionEntry = {
  confidence: 0.85,
  function: "heal",
  primary: true,
  scope: null,
  source: "supporter",
  strength: 0.9,
  target: "damage",
};

const HEAL_CARD = {
  abilities: null, attacks: null, category: "trainer", dexId: null, docId: "SSP-076",
  effect: "Heal 100 damage from your Active Pokémon.", energyType: null, evolveFrom: null,
  hp: null, image: null, liveCode: null, localId: null, name: "Jumbo Ice Cream", rarity: null, regulationMark: "H",
  resistances: null, retreat: null, searchTokens: ["heal", "100", "damage", "active", "pokemon"],
  setId: null, setName: "Surging Sparks", stage: null, subtypes: null, suffix: null, trainerType: "Item",
  types: null, weaknesses: null,
};

const ATTACKER_CARD = {
  ...HEAL_CARD,
  docId: "SSP-200",
  effect: null,
  name: "Random Attacker",
  searchTokens: ["random", "attacker"],
};

const CARD_SEARCH: CardSearch = {
  getByDocId: (id) => Effect.succeed(id === "SSP-076" ? HEAL_CARD : ATTACKER_CARD),
  getByRef: () => Effect.succeed(null),
  getByRefs: () => Effect.succeed([]),
  listStandard: () => Effect.succeed([]),
  searchByToken: () => Effect.succeed([]),
  searchByTokens: () => Effect.succeed([HEAL_CARD]),
};

const FUNCTIONS: CardFunctionQueries = {
  findByFunction: (fn) => Effect.succeed(fn === "heal" ? ["SSP-076"] : []),
  getForCard: () => Effect.succeed(null),
  getForCards: () => Effect.succeed(new Map([["SSP-076", [HEAL_ENTRY]]])),
  listClassifiedIds: () => Effect.succeed(new Set<string>()),
  listLowConfidence: () => Effect.succeed([]),
};

const INDEX: EmbeddingIndex = {
  getVector: () => Effect.succeed(null),
  search: () => Effect.succeed([{ cardId: "SSP-200", score: 0.9 }, { cardId: "SSP-076", score: 0.6 }]),
  searchWithin: () => Effect.succeed([]),
  size: () => Effect.succeed(2),
};

const PROFILES: ArchetypeProfileQueries = {
  listAll: () => Effect.succeed([]),
};

const PARSER: CardFunctionQueryParser = {
  parse: () =>
    Effect.succeed({
      attributes: {},
      freeTextForVector: "heal damage",
      functions: [{ function: "heal" }],
      tilt: "structured",
    }),
};

const VERTEX: VertexAiService = {
  embedBatch: () => Effect.succeed([]),
  embedText: () => Effect.succeed([1, 0, 0]),
  generateContent: () => Effect.succeed(""),
  generateJson: () => Effect.succeed({}),
};

const REPOSITORY: CardRepository = {
  getAllSets: () => Effect.die("not used"),
  getAllStandardCardNames: () => Effect.succeed(["Jumbo Ice Cream", "Random Attacker", "Newer Heal"]),
  getCard: () => Effect.die("not used"),
  getCardsByName: () => Effect.die("not used"),
  getSetByLiveCode: () => Effect.die("not used"),
  getStandardPrintsByName: () => Effect.die("not used"),
};

describe("CardFunctionSearch", () => {
  it("ranks the structured function match above the dense-only match", async () => {
    const search = makeCardFunctionSearch({
      cards: CARD_SEARCH,
      functions: FUNCTIONS,
      index: INDEX,
      parser: PARSER,
      profiles: PROFILES,
      repository: REPOSITORY,
      vertex: VERTEX,
    });

    const results = await Effect.runPromise(
      search.search({ text: "what heals damage" }),
    );

    expect(results.length).toBeGreaterThanOrEqual(1);
    expect(results[0]?.cardId).toBe("SSP-076");
    expect(results[0]?.matchedEntries.map((e) => e.function)).toContain("heal");
  });

  it("filters by attributes", async () => {
    const search = makeCardFunctionSearch({
      cards: CARD_SEARCH, functions: FUNCTIONS, index: INDEX, parser: PARSER, profiles: PROFILES, repository: REPOSITORY, vertex: VERTEX,
    });

    const results = await Effect.runPromise(
      search.search({ attributes: { category: "energy" } }),
    );

    expect(results).toHaveLength(0);
  });

  it("matches attributes case-insensitively (card data is capitalized)", async () => {
    const capCard = { ...HEAL_CARD, category: "Trainer", stage: "Basic", types: ["Psychic"] };
    const cards: CardSearch = {
      getByDocId: () => Effect.succeed(capCard),
      getByRef: () => Effect.succeed(null),
      getByRefs: () => Effect.succeed([]),
      listStandard: () => Effect.succeed([]),
      searchByToken: () => Effect.succeed([]),
      searchByTokens: () => Effect.succeed([capCard]),
    };
    const functions: CardFunctionQueries = {
      findByFunction: () => Effect.succeed(["SSP-076"]),
      getForCard: () => Effect.succeed(null),
      getForCards: () => Effect.succeed(new Map([["SSP-076", [HEAL_ENTRY]]])),
      listClassifiedIds: () => Effect.succeed(new Set<string>()),
      listLowConfidence: () => Effect.succeed([]),
    };
    const search = makeCardFunctionSearch({
      cards, functions, index: INDEX, parser: PARSER, profiles: PROFILES, repository: REPOSITORY, vertex: VERTEX,
    });

    const results = await Effect.runPromise(
      search.search({
        attributes: { category: "trainer", stage: "basic", type: "psychic" },
        functions: [{ function: "heal" }],
      }),
    );

    expect(results.map((r) => r.cardId)).toEqual(["SSP-076"]);
  });

  it("normalizes a colloquial type name against card.types", async () => {
    const card = { ...HEAL_CARD, category: "pokemon", types: ["Darkness"] };
    const cards: CardSearch = {
      getByDocId: () => Effect.succeed(card),
      getByRef: () => Effect.succeed(null),
      getByRefs: () => Effect.succeed([]),
      listStandard: () => Effect.succeed([]),
      searchByToken: () => Effect.succeed([]),
      searchByTokens: () => Effect.succeed([card]),
    };
    const functions: CardFunctionQueries = {
      findByFunction: () => Effect.succeed(["SSP-076"]),
      getForCard: () => Effect.succeed(null),
      getForCards: () => Effect.succeed(new Map([["SSP-076", [HEAL_ENTRY]]])),
      listClassifiedIds: () => Effect.succeed(new Set<string>()),
      listLowConfidence: () => Effect.succeed([]),
    };
    const search = makeCardFunctionSearch({ cards, functions, index: INDEX, parser: PARSER, profiles: PROFILES, repository: REPOSITORY, vertex: VERTEX });

    const results = await Effect.runPromise(
      search.search({ attributes: { type: "dark" }, functions: [{ function: "heal" }] }),
    );

    expect(results.map((r) => r.cardId)).toEqual(["SSP-076"]);
  });

  it("normalizes a colloquial attack energy name against attack cost", async () => {
    const card = { ...HEAL_CARD, attacks: [{ cost: ["Lightning"], damage: "40", name: "Thunder" }], category: "pokemon" };
    const cards: CardSearch = {
      getByDocId: () => Effect.succeed(card),
      getByRef: () => Effect.succeed(null),
      getByRefs: () => Effect.succeed([]),
      listStandard: () => Effect.succeed([]),
      searchByToken: () => Effect.succeed([]),
      searchByTokens: () => Effect.succeed([card]),
    };
    const functions: CardFunctionQueries = {
      findByFunction: () => Effect.succeed(["SSP-076"]),
      getForCard: () => Effect.succeed(null),
      getForCards: () => Effect.succeed(new Map([["SSP-076", [HEAL_ENTRY]]])),
      listClassifiedIds: () => Effect.succeed(new Set<string>()),
      listLowConfidence: () => Effect.succeed([]),
    };
    const search = makeCardFunctionSearch({ cards, functions, index: INDEX, parser: PARSER, profiles: PROFILES, repository: REPOSITORY, vertex: VERTEX });

    const results = await Effect.runPromise(
      search.search({ attributes: { attackEnergy: "electric" }, functions: [{ function: "heal" }] }),
    );

    expect(results.map((r) => r.cardId)).toEqual(["SSP-076"]);
  });

  it("filters attack energy cost independently from the Pokémon's own type", async () => {
    const waterFire = { ...HEAL_CARD, attacks: [{ cost: ["Fire"], damage: "40", name: "Flame" }], category: "pokemon", types: ["Water"] };
    const cards: CardSearch = {
      getByDocId: () => Effect.succeed(waterFire),
      getByRef: () => Effect.succeed(null),
      getByRefs: () => Effect.succeed([]),
      listStandard: () => Effect.succeed([]),
      searchByToken: () => Effect.succeed([]),
      searchByTokens: () => Effect.succeed([waterFire]),
    };
    const functions: CardFunctionQueries = {
      findByFunction: () => Effect.succeed(["SSP-076"]),
      getForCard: () => Effect.succeed(null),
      getForCards: () => Effect.succeed(new Map([["SSP-076", [HEAL_ENTRY]]])),
      listClassifiedIds: () => Effect.succeed(new Set<string>()),
      listLowConfidence: () => Effect.succeed([]),
    };
    const search = makeCardFunctionSearch({ cards, functions, index: INDEX, parser: PARSER, profiles: PROFILES, repository: REPOSITORY, vertex: VERTEX });

    const byType = await Effect.runPromise(search.search({ attributes: { type: "water" }, functions: [{ function: "heal" }] }));
    expect(byType.map((r) => r.cardId)).toEqual(["SSP-076"]);

    const byWaterCost = await Effect.runPromise(search.search({ attributes: { attackEnergy: "water" }, functions: [{ function: "heal" }] }));
    expect(byWaterCost).toHaveLength(0);

    const byFireCost = await Effect.runPromise(search.search({ attributes: { attackEnergy: "fire" }, functions: [{ function: "heal" }] }));
    expect(byFireCost.map((r) => r.cardId)).toEqual(["SSP-076"]);
  });

  it("rejects an attack energy filter for a card with no attacks", async () => {
    const trainer = { ...HEAL_CARD, attacks: null, category: "trainer" };
    const cards: CardSearch = {
      getByDocId: () => Effect.succeed(trainer),
      getByRef: () => Effect.succeed(null),
      getByRefs: () => Effect.succeed([]),
      listStandard: () => Effect.succeed([]),
      searchByToken: () => Effect.succeed([]),
      searchByTokens: () => Effect.succeed([trainer]),
    };
    const functions: CardFunctionQueries = {
      findByFunction: () => Effect.succeed(["SSP-076"]),
      getForCard: () => Effect.succeed(null),
      getForCards: () => Effect.succeed(new Map([["SSP-076", [HEAL_ENTRY]]])),
      listClassifiedIds: () => Effect.succeed(new Set<string>()),
      listLowConfidence: () => Effect.succeed([]),
    };
    const search = makeCardFunctionSearch({ cards, functions, index: INDEX, parser: PARSER, profiles: PROFILES, repository: REPOSITORY, vertex: VERTEX });

    const results = await Effect.runPromise(
      search.search({ attributes: { attackEnergy: "water" }, functions: [{ function: "heal" }] }),
    );

    expect(results).toHaveLength(0);
  });

  it("rejects a type filter for a card with no types", async () => {
    const trainer = { ...HEAL_CARD, category: "trainer", types: null };
    const cards: CardSearch = {
      getByDocId: () => Effect.succeed(trainer),
      getByRef: () => Effect.succeed(null),
      getByRefs: () => Effect.succeed([]),
      listStandard: () => Effect.succeed([]),
      searchByToken: () => Effect.succeed([]),
      searchByTokens: () => Effect.succeed([trainer]),
    };
    const functions: CardFunctionQueries = {
      findByFunction: () => Effect.succeed(["SSP-076"]),
      getForCard: () => Effect.succeed(null),
      getForCards: () => Effect.succeed(new Map([["SSP-076", [HEAL_ENTRY]]])),
      listClassifiedIds: () => Effect.succeed(new Set<string>()),
      listLowConfidence: () => Effect.succeed([]),
    };
    const search = makeCardFunctionSearch({ cards, functions, index: INDEX, parser: PARSER, profiles: PROFILES, repository: REPOSITORY, vertex: VERTEX });

    const results = await Effect.runPromise(
      search.search({ attributes: { type: "dark" }, functions: [{ function: "heal" }] }),
    );

    expect(results).toHaveLength(0);
  });

  it("matches attack energy against any cost slot, including mixed costs", async () => {
    const mixed = { ...HEAL_CARD, attacks: [{ cost: ["Water", "Colorless"], damage: "30", name: "Splash" }], category: "pokemon" };
    const cards: CardSearch = {
      getByDocId: () => Effect.succeed(mixed),
      getByRef: () => Effect.succeed(null),
      getByRefs: () => Effect.succeed([]),
      listStandard: () => Effect.succeed([]),
      searchByToken: () => Effect.succeed([]),
      searchByTokens: () => Effect.succeed([mixed]),
    };
    const functions: CardFunctionQueries = {
      findByFunction: () => Effect.succeed(["SSP-076"]),
      getForCard: () => Effect.succeed(null),
      getForCards: () => Effect.succeed(new Map([["SSP-076", [HEAL_ENTRY]]])),
      listClassifiedIds: () => Effect.succeed(new Set<string>()),
      listLowConfidence: () => Effect.succeed([]),
    };
    const search = makeCardFunctionSearch({ cards, functions, index: INDEX, parser: PARSER, profiles: PROFILES, repository: REPOSITORY, vertex: VERTEX });

    const results = await Effect.runPromise(
      search.search({ attributes: { attackEnergy: "water" }, functions: [{ function: "heal" }] }),
    );

    expect(results.map((r) => r.cardId)).toEqual(["SSP-076"]);
  });

  it("matches attack energy when any attack costs that energy", async () => {
    const twoAttacks = {
      ...HEAL_CARD,
      attacks: [
        { cost: ["Colorless"], damage: "10", name: "Tackle" },
        { cost: ["Water"], damage: "20", name: "Splash" },
      ],
      category: "pokemon",
    };
    const cards: CardSearch = {
      getByDocId: () => Effect.succeed(twoAttacks),
      getByRef: () => Effect.succeed(null),
      getByRefs: () => Effect.succeed([]),
      listStandard: () => Effect.succeed([]),
      searchByToken: () => Effect.succeed([]),
      searchByTokens: () => Effect.succeed([twoAttacks]),
    };
    const functions: CardFunctionQueries = {
      findByFunction: () => Effect.succeed(["SSP-076"]),
      getForCard: () => Effect.succeed(null),
      getForCards: () => Effect.succeed(new Map([["SSP-076", [HEAL_ENTRY]]])),
      listClassifiedIds: () => Effect.succeed(new Set<string>()),
      listLowConfidence: () => Effect.succeed([]),
    };
    const search = makeCardFunctionSearch({ cards, functions, index: INDEX, parser: PARSER, profiles: PROFILES, repository: REPOSITORY, vertex: VERTEX });

    const results = await Effect.runPromise(
      search.search({ attributes: { attackEnergy: "water" }, functions: [{ function: "heal" }] }),
    );

    expect(results.map((r) => r.cardId)).toEqual(["SSP-076"]);
  });

  it("lets explicit query attributes override parser-derived attributes", async () => {
    const fireCost = { ...HEAL_CARD, attacks: [{ cost: ["Fire"], damage: "40", name: "Flame" }], category: "pokemon" };
    const cards: CardSearch = {
      getByDocId: () => Effect.succeed(fireCost),
      getByRef: () => Effect.succeed(null),
      getByRefs: () => Effect.succeed([]),
      listStandard: () => Effect.succeed([]),
      searchByToken: () => Effect.succeed([]),
      searchByTokens: () => Effect.succeed([fireCost]),
    };
    const functions: CardFunctionQueries = {
      findByFunction: () => Effect.succeed(["SSP-076"]),
      getForCard: () => Effect.succeed(null),
      getForCards: () => Effect.succeed(new Map([["SSP-076", [HEAL_ENTRY]]])),
      listClassifiedIds: () => Effect.succeed(new Set<string>()),
      listLowConfidence: () => Effect.succeed([]),
    };
    const parser: CardFunctionQueryParser = {
      parse: () => Effect.succeed({ attributes: { attackEnergy: "water" }, freeTextForVector: "water energy attack", functions: [{ function: "heal" }], tilt: "structured" }),
    };
    const search = makeCardFunctionSearch({ cards, functions, index: INDEX, parser, profiles: PROFILES, repository: REPOSITORY, vertex: VERTEX });

    // The caller's explicit "fire" wins over the parser's "water" cue.
    const results = await Effect.runPromise(
      search.search({ attributes: { attackEnergy: "fire" }, functions: [{ function: "heal" }], text: "water energy attack" }),
    );

    expect(results.map((r) => r.cardId)).toEqual(["SSP-076"]);
  });

  it("returns matching cards for an attribute-only query", async () => {
    const water = { ...HEAL_CARD, category: "pokemon", docId: "WATER-1", name: "Water Locker", types: ["Water"] };
    const fire = { ...HEAL_CARD, category: "pokemon", docId: "FIRE-1", name: "Fire Flinger", types: ["Fire"] };
    const cards: CardSearch = {
      getByDocId: () => Effect.succeed(null),
      getByRef: () => Effect.succeed(null),
      getByRefs: () => Effect.succeed([]),
      listStandard: () => Effect.succeed([water, fire]),
      searchByToken: () => Effect.succeed([]),
      searchByTokens: () => Effect.succeed([]),
    };
    const functions: CardFunctionQueries = {
      findByFunction: () => Effect.succeed([]),
      getForCard: () => Effect.succeed(null),
      getForCards: () => Effect.succeed(new Map()),
      listClassifiedIds: () => Effect.succeed(new Set<string>()),
      listLowConfidence: () => Effect.succeed([]),
    };
    const repository: CardRepository = {
      getAllSets: () => Effect.die("not used"),
      getAllStandardCardNames: () => Effect.succeed(["Water Locker", "Fire Flinger"]),
      getCard: () => Effect.die("not used"),
      getCardsByName: () => Effect.die("not used"),
      getSetByLiveCode: () => Effect.die("not used"),
      getStandardPrintsByName: () => Effect.die("not used"),
    };
    const search = makeCardFunctionSearch({ cards, functions, index: INDEX, parser: PARSER, profiles: PROFILES, repository, vertex: VERTEX });

    const results = await Effect.runPromise(
      search.search({ attributes: { type: "water" } }),
    );

    expect(results.map((r) => r.name)).toEqual(["Water Locker"]);
  });

  it("applies regMarkMin as a floor on regulation mark", async () => {
    const cardH = { ...HEAL_CARD, docId: "SSP-076" };
    const cardI = { ...HEAL_CARD, docId: "SSP-077", name: "Newer Heal", regulationMark: "I" };
    const cards: CardSearch = {
      getByDocId: (id) => Effect.succeed(id === "SSP-076" ? cardH : cardI),
      getByRef: () => Effect.succeed(null),
      getByRefs: () => Effect.succeed([]),
      listStandard: () => Effect.succeed([]),
      searchByToken: () => Effect.succeed([]),
      searchByTokens: () => Effect.succeed([]),
    };
    const functions: CardFunctionQueries = {
      findByFunction: () => Effect.succeed(["SSP-076", "SSP-077"]),
      getForCard: () => Effect.succeed(null),
      getForCards: () => Effect.succeed(new Map([["SSP-076", [HEAL_ENTRY]], ["SSP-077", [HEAL_ENTRY]]])),
      listClassifiedIds: () => Effect.succeed(new Set<string>()),
      listLowConfidence: () => Effect.succeed([]),
    };
    const search = makeCardFunctionSearch({ cards, functions, index: INDEX, parser: PARSER, profiles: PROFILES, repository: REPOSITORY, vertex: VERTEX });

    const results = await Effect.runPromise(
      search.search({ functions: [{ function: "heal" }], regMarkMin: "I" }),
    );

    expect(results.map((r) => r.cardId)).toEqual(["SSP-077"]);
  });

  it("applies regMarkMax as a ceiling on regulation mark", async () => {
    const cardH = { ...HEAL_CARD, docId: "SSP-076" };
    const cardJ = { ...HEAL_CARD, docId: "SSP-077", name: "Newer Heal", regulationMark: "J" };
    const cards: CardSearch = {
      getByDocId: (id) => Effect.succeed(id === "SSP-076" ? cardH : cardJ),
      getByRef: () => Effect.succeed(null),
      getByRefs: () => Effect.succeed([]),
      listStandard: () => Effect.succeed([]),
      searchByToken: () => Effect.succeed([]),
      searchByTokens: () => Effect.succeed([]),
    };
    const functions: CardFunctionQueries = {
      findByFunction: () => Effect.succeed(["SSP-076", "SSP-077"]),
      getForCard: () => Effect.succeed(null),
      getForCards: () => Effect.succeed(new Map([["SSP-076", [HEAL_ENTRY]], ["SSP-077", [HEAL_ENTRY]]])),
      listClassifiedIds: () => Effect.succeed(new Set<string>()),
      listLowConfidence: () => Effect.succeed([]),
    };
    const search = makeCardFunctionSearch({ cards, functions, index: INDEX, parser: PARSER, profiles: PROFILES, repository: REPOSITORY, vertex: VERTEX });

    const results = await Effect.runPromise(
      search.search({ functions: [{ function: "heal" }], regMarkMax: "I" }),
    );

    expect(results.map((r) => r.cardId)).toEqual(["SSP-076"]);
  });

  it("caches the standard card list across attribute-only queries", async () => {
    let listStandardCalls = 0;
    const water = { ...HEAL_CARD, category: "pokemon", docId: "WATER-1", name: "Water Locker", types: ["Water"] };
    const cards: CardSearch = {
      getByDocId: () => Effect.succeed(null),
      getByRef: () => Effect.succeed(null),
      getByRefs: () => Effect.succeed([]),
      listStandard: () => {
        listStandardCalls += 1;
        return Effect.succeed([water]);
      },
      searchByToken: () => Effect.succeed([]),
      searchByTokens: () => Effect.succeed([]),
    };
    const functions: CardFunctionQueries = {
      findByFunction: () => Effect.succeed([]),
      getForCard: () => Effect.succeed(null),
      getForCards: () => Effect.succeed(new Map()),
      listClassifiedIds: () => Effect.succeed(new Set<string>()),
      listLowConfidence: () => Effect.succeed([]),
    };
    const repository: CardRepository = {
      getAllSets: () => Effect.die("not used"),
      getAllStandardCardNames: () => Effect.succeed(["Water Locker"]),
      getCard: () => Effect.die("not used"),
      getCardsByName: () => Effect.die("not used"),
      getSetByLiveCode: () => Effect.die("not used"),
      getStandardPrintsByName: () => Effect.die("not used"),
    };
    const search = makeCardFunctionSearch({ cards, functions, index: INDEX, parser: PARSER, profiles: PROFILES, repository, vertex: VERTEX });

    await Effect.runPromise(search.search({ attributes: { type: "water" } }));
    await Effect.runPromise(search.search({ attributes: { type: "water" } }));

    expect(listStandardCalls).toBe(1);
  });

  it("pushes the regulation-mark range into listStandard", async () => {
    const received: { regMarkMax?: string; regMarkMin?: string }[] = [];
    const water = { ...HEAL_CARD, category: "pokemon", docId: "WATER-1", name: "Water Locker", types: ["Water"] };
    const cards: CardSearch = {
      getByDocId: () => Effect.succeed(null),
      getByRef: () => Effect.succeed(null),
      getByRefs: () => Effect.succeed([]),
      listStandard: (opts) => {
        received.push(opts ?? {});
        return Effect.succeed([water]);
      },
      searchByToken: () => Effect.succeed([]),
      searchByTokens: () => Effect.succeed([]),
    };
    const functions: CardFunctionQueries = {
      findByFunction: () => Effect.succeed([]),
      getForCard: () => Effect.succeed(null),
      getForCards: () => Effect.succeed(new Map()),
      listClassifiedIds: () => Effect.succeed(new Set<string>()),
      listLowConfidence: () => Effect.succeed([]),
    };
    const repository: CardRepository = {
      getAllSets: () => Effect.die("not used"),
      getAllStandardCardNames: () => Effect.succeed(["Water Locker"]),
      getCard: () => Effect.die("not used"),
      getCardsByName: () => Effect.die("not used"),
      getSetByLiveCode: () => Effect.die("not used"),
      getStandardPrintsByName: () => Effect.die("not used"),
    };
    const search = makeCardFunctionSearch({ cards, functions, index: INDEX, parser: PARSER, profiles: PROFILES, repository, vertex: VERTEX });

    await Effect.runPromise(
      search.search({ attributes: { type: "water" }, regMarkMax: "J", regMarkMin: "I" }),
    );

    expect(received).toEqual([{ regMarkMax: "J", regMarkMin: "I" }]);
  });

  it("normalizes a lowercase regMarkMin", async () => {
    const cardH = { ...HEAL_CARD, docId: "SSP-076" };
    const cardI = { ...HEAL_CARD, docId: "SSP-077", name: "Newer Heal", regulationMark: "I" };
    const cards: CardSearch = {
      getByDocId: (id) => Effect.succeed(id === "SSP-076" ? cardH : cardI),
      getByRef: () => Effect.succeed(null),
      getByRefs: () => Effect.succeed([]),
      listStandard: () => Effect.succeed([]),
      searchByToken: () => Effect.succeed([]),
      searchByTokens: () => Effect.succeed([]),
    };
    const functions: CardFunctionQueries = {
      findByFunction: () => Effect.succeed(["SSP-076", "SSP-077"]),
      getForCard: () => Effect.succeed(null),
      getForCards: () => Effect.succeed(new Map([["SSP-076", [HEAL_ENTRY]], ["SSP-077", [HEAL_ENTRY]]])),
      listClassifiedIds: () => Effect.succeed(new Set<string>()),
      listLowConfidence: () => Effect.succeed([]),
    };
    const search = makeCardFunctionSearch({ cards, functions, index: INDEX, parser: PARSER, profiles: PROFILES, repository: REPOSITORY, vertex: VERTEX });

    const results = await Effect.runPromise(
      search.search({ functions: [{ function: "heal" }], regMarkMin: "i" }),
    );

    expect(results.map((r) => r.cardId)).toEqual(["SSP-077"]);
  });

  it("normalizes a lowercase regMarkMax", async () => {
    const cardH = { ...HEAL_CARD, docId: "SSP-076" };
    const cardJ = { ...HEAL_CARD, docId: "SSP-077", name: "Newer Heal", regulationMark: "J" };
    const cards: CardSearch = {
      getByDocId: (id) => Effect.succeed(id === "SSP-076" ? cardH : cardJ),
      getByRef: () => Effect.succeed(null),
      getByRefs: () => Effect.succeed([]),
      listStandard: () => Effect.succeed([]),
      searchByToken: () => Effect.succeed([]),
      searchByTokens: () => Effect.succeed([]),
    };
    const functions: CardFunctionQueries = {
      findByFunction: () => Effect.succeed(["SSP-076", "SSP-077"]),
      getForCard: () => Effect.succeed(null),
      getForCards: () => Effect.succeed(new Map([["SSP-076", [HEAL_ENTRY]], ["SSP-077", [HEAL_ENTRY]]])),
      listClassifiedIds: () => Effect.succeed(new Set<string>()),
      listLowConfidence: () => Effect.succeed([]),
    };
    const search = makeCardFunctionSearch({ cards, functions, index: INDEX, parser: PARSER, profiles: PROFILES, repository: REPOSITORY, vertex: VERTEX });

    const results = await Effect.runPromise(
      search.search({ functions: [{ function: "heal" }], regMarkMax: "i" }),
    );

    expect(results.map((r) => r.cardId)).toEqual(["SSP-076"]);
  });

  it("clamps regMarkMin below Standard up to H", async () => {
    const cardG = { ...HEAL_CARD, docId: "SSP-076", regulationMark: "G" };
    const cardH = { ...HEAL_CARD, docId: "SSP-077", name: "Newer Heal", regulationMark: "H" };
    const cards: CardSearch = {
      getByDocId: (id) => Effect.succeed(id === "SSP-076" ? cardG : cardH),
      getByRef: () => Effect.succeed(null),
      getByRefs: () => Effect.succeed([]),
      listStandard: () => Effect.succeed([]),
      searchByToken: () => Effect.succeed([]),
      searchByTokens: () => Effect.succeed([]),
    };
    const functions: CardFunctionQueries = {
      findByFunction: () => Effect.succeed(["SSP-076", "SSP-077"]),
      getForCard: () => Effect.succeed(null),
      getForCards: () => Effect.succeed(new Map([["SSP-076", [HEAL_ENTRY]], ["SSP-077", [HEAL_ENTRY]]])),
      listClassifiedIds: () => Effect.succeed(new Set<string>()),
      listLowConfidence: () => Effect.succeed([]),
    };
    const search = makeCardFunctionSearch({ cards, functions, index: INDEX, parser: PARSER, profiles: PROFILES, repository: REPOSITORY, vertex: VERTEX });

    const results = await Effect.runPromise(
      search.search({ functions: [{ function: "heal" }], regMarkMin: "g" }),
    );

    expect(results.map((r) => r.cardId)).toEqual(["SSP-077"]);
  });

  it("caches the standard list per regulation-mark range", async () => {
    const calls: string[] = [];
    const water = { ...HEAL_CARD, category: "pokemon", docId: "WATER-1", name: "Water Locker", types: ["Water"] };
    const cards: CardSearch = {
      getByDocId: () => Effect.succeed(null),
      getByRef: () => Effect.succeed(null),
      getByRefs: () => Effect.succeed([]),
      listStandard: (opts) => {
        calls.push(`${opts?.regMarkMin ?? ""}:${opts?.regMarkMax ?? ""}`);
        return Effect.succeed([water]);
      },
      searchByToken: () => Effect.succeed([]),
      searchByTokens: () => Effect.succeed([]),
    };
    const functions: CardFunctionQueries = {
      findByFunction: () => Effect.succeed([]),
      getForCard: () => Effect.succeed(null),
      getForCards: () => Effect.succeed(new Map()),
      listClassifiedIds: () => Effect.succeed(new Set<string>()),
      listLowConfidence: () => Effect.succeed([]),
    };
    const repository: CardRepository = {
      getAllSets: () => Effect.die("not used"),
      getAllStandardCardNames: () => Effect.succeed(["Water Locker"]),
      getCard: () => Effect.die("not used"),
      getCardsByName: () => Effect.die("not used"),
      getSetByLiveCode: () => Effect.die("not used"),
      getStandardPrintsByName: () => Effect.die("not used"),
    };
    const search = makeCardFunctionSearch({ cards, functions, index: INDEX, parser: PARSER, profiles: PROFILES, repository, vertex: VERTEX });

    await Effect.runPromise(search.search({ attributes: { type: "water" }, regMarkMax: "I" }));
    await Effect.runPromise(search.search({ attributes: { type: "water" }, regMarkMax: "J" }));

    expect(calls).toEqual(["H:I", "H:J"]);
  });

  it("excludes a pre-H printing of a legal name from attribute-only search", async () => {
    const oldPrint = { ...HEAL_CARD, category: "pokemon", docId: "OLD-1", name: "Water Locker", regulationMark: "E", types: ["Water"] };
    const cards: CardSearch = {
      getByDocId: () => Effect.succeed(null),
      getByRef: () => Effect.succeed(null),
      getByRefs: () => Effect.succeed([]),
      listStandard: () => Effect.succeed([oldPrint]),
      searchByToken: () => Effect.succeed([]),
      searchByTokens: () => Effect.succeed([]),
    };
    const functions: CardFunctionQueries = {
      findByFunction: () => Effect.succeed([]),
      getForCard: () => Effect.succeed(null),
      getForCards: () => Effect.succeed(new Map()),
      listClassifiedIds: () => Effect.succeed(new Set<string>()),
      listLowConfidence: () => Effect.succeed([]),
    };
    const repository: CardRepository = {
      getAllSets: () => Effect.die("not used"),
      getAllStandardCardNames: () => Effect.succeed(["Water Locker"]),
      getCard: () => Effect.die("not used"),
      getCardsByName: () => Effect.die("not used"),
      getSetByLiveCode: () => Effect.die("not used"),
      getStandardPrintsByName: () => Effect.die("not used"),
    };
    const search = makeCardFunctionSearch({ cards, functions, index: INDEX, parser: PARSER, profiles: PROFILES, repository, vertex: VERTEX });

    const results = await Effect.runPromise(
      search.search({ attributes: { type: "water" } }),
    );

    expect(results).toHaveLength(0);
  });

  it("degrades gracefully when the dense index fails", async () => {
    const failingIndex: EmbeddingIndex = {
      getVector: () => Effect.fail(new EmbeddingIndexError({ message: "blob missing" })),
      search: () => Effect.fail(new EmbeddingIndexError({ message: "blob missing" })),
      searchWithin: () => Effect.fail(new EmbeddingIndexError({ message: "blob missing" })),
      size: () => Effect.fail(new EmbeddingIndexError({ message: "blob missing" })),
    };
    const search = makeCardFunctionSearch({
      cards: CARD_SEARCH, functions: FUNCTIONS, index: failingIndex, parser: PARSER, profiles: PROFILES, repository: REPOSITORY, vertex: VERTEX,
    });

    const results = await Effect.runPromise(
      search.search({ text: "what heals damage" }),
    );

    // Dense fails, but sparse + structured still surface the heal card.
    expect(results.map((r) => r.cardId)).toContain("SSP-076");
  });

  it("falls back to query text when the parser returns an empty freeTextForVector", async () => {
    const emptyFreeParser: CardFunctionQueryParser = {
      parse: () => Effect.succeed({ attributes: {}, freeTextForVector: "", functions: [], tilt: "none" }),
    };
    let embedded = "";
    let searched: string[] = [];
    const vertex: VertexAiService = {
      embedBatch: () => Effect.succeed([]),
      embedText: (t) => {
        embedded = t;
        return Effect.succeed([1, 0, 0]);
      },
      generateContent: () => Effect.succeed(""),
      generateJson: () => Effect.succeed({}),
    };
    const cards: CardSearch = {
      ...CARD_SEARCH,
      searchByTokens: (tokens) => {
        searched = [...tokens];
        return Effect.succeed([HEAL_CARD]);
      },
    };
    const search = makeCardFunctionSearch({
      cards, functions: FUNCTIONS, index: INDEX, parser: emptyFreeParser, profiles: PROFILES, repository: REPOSITORY, vertex,
    });

    await Effect.runPromise(search.search({ text: "heal active damage" }));

    expect(embedded).toBe("heal active damage");
    expect(searched).toEqual(["heal", "active", "damage"]);
  });

  it("breaks score ties by regulation mark (newest first)", async () => {
    const healCardI = { ...HEAL_CARD, docId: "SSP-077", name: "Newer Heal", regulationMark: "I" };
    const cards: CardSearch = {
      getByDocId: (id) => Effect.succeed(id === "SSP-076" ? HEAL_CARD : healCardI),
      getByRef: () => Effect.succeed(null),
      getByRefs: () => Effect.succeed([]),
      listStandard: () => Effect.succeed([]),
      searchByToken: () => Effect.succeed([]),
      searchByTokens: () => Effect.succeed([]),
    };
    const functions: CardFunctionQueries = {
      findByFunction: () => Effect.succeed(["SSP-076", "SSP-077"]),
      getForCard: () => Effect.succeed(null),
      getForCards: () => Effect.succeed(new Map([["SSP-076", [HEAL_ENTRY]], ["SSP-077", [HEAL_ENTRY]]])),
      listClassifiedIds: () => Effect.succeed(new Set<string>()),
      listLowConfidence: () => Effect.succeed([]),
    };
    const search = makeCardFunctionSearch({
      cards, functions, index: INDEX, parser: PARSER, profiles: PROFILES, repository: REPOSITORY, vertex: VERTEX,
    });

    const results = await Effect.runPromise(
      search.search({ functions: [{ function: "heal" }] }),
    );

    // Identical fused scores; the tie-break prefers the newest regulation mark.
    expect(results.map((r) => r.cardId)).toEqual(["SSP-077", "SSP-076"]);
  });

  it("breaks equal-relevance ties by play rate (staples above niche)", async () => {
    const staple = { ...HEAL_CARD, docId: "SSP-100", name: "Staple Heal" };
    const niche = { ...HEAL_CARD, docId: "SSP-101", name: "Niche Heal" };
    const cards: CardSearch = {
      getByDocId: (id) => Effect.succeed(id === "SSP-100" ? staple : niche),
      getByRef: () => Effect.succeed(null),
      getByRefs: () => Effect.succeed([]),
      listStandard: () => Effect.succeed([]),
      searchByToken: () => Effect.succeed([]),
      searchByTokens: () => Effect.succeed([]),
    };
    const functions: CardFunctionQueries = {
      findByFunction: () => Effect.succeed(["SSP-100", "SSP-101"]),
      getForCard: () => Effect.succeed(null),
      getForCards: () => Effect.succeed(new Map([["SSP-100", [HEAL_ENTRY]], ["SSP-101", [HEAL_ENTRY]]])),
      listClassifiedIds: () => Effect.succeed(new Set<string>()),
      listLowConfidence: () => Effect.succeed([]),
    };
    const profiles: ArchetypeProfileQueries = {
      listAll: () =>
        Effect.succeed([
          makeProfile({
            coreCards: [{ avgCopies: 4, category: "trainer", name: "Staple Heal", weightedInclusion: 0.5 }],
            totalWeightedLists: 10,
            variableCards: [{ avgCopies: 1, inclusion: 0.1, name: "Niche Heal" }],
          }),
        ]),
    };
    const repository: CardRepository = {
      getAllSets: () => Effect.die("not used"),
      getAllStandardCardNames: () => Effect.succeed(["Staple Heal", "Niche Heal"]),
      getCard: () => Effect.die("not used"),
      getCardsByName: () => Effect.die("not used"),
      getSetByLiveCode: () => Effect.die("not used"),
      getStandardPrintsByName: () => Effect.die("not used"),
    };
    const search = makeCardFunctionSearch({
      cards, functions, index: INDEX, parser: PARSER, profiles, repository, vertex: VERTEX,
    });

    const results = await Effect.runPromise(
      search.search({ functions: [{ function: "heal" }] }),
    );

    expect(results.map((r) => r.name)).toEqual(["Staple Heal", "Niche Heal"]);
    expect(results[0]?.playRate).toBeGreaterThan(results[1]?.playRate ?? 0);
    expect(results[0]?.card.name).toBe("Staple Heal");
  });

  it("surfaces a non-literal function staple above a literal niche card", async () => {
    // "Repair Directive" matches the heal function but its text does NOT say "heal".
    const staple = { ...HEAL_CARD, docId: "SSP-100", name: "Repair Directive", searchTokens: ["repair", "damage", "active"] };
    // "Literal Heal" literally says heal (so the old lexical score would rank it higher).
    const niche = { ...HEAL_CARD, docId: "SSP-101", name: "Literal Heal", searchTokens: ["heal", "damage", "active"] };

    const cards: CardSearch = {
      getByDocId: (id) => Effect.succeed(id === "SSP-100" ? staple : niche),
      getByRef: () => Effect.succeed(null),
      getByRefs: () => Effect.succeed([]),
      listStandard: () => Effect.succeed([]),
      searchByToken: () => Effect.succeed([]),
      searchByTokens: () => Effect.succeed([]),
    };
    const functions: CardFunctionQueries = {
      findByFunction: () => Effect.succeed(["SSP-100", "SSP-101"]),
      getForCard: () => Effect.succeed(null),
      getForCards: () => Effect.succeed(new Map([["SSP-100", [HEAL_ENTRY]], ["SSP-101", [HEAL_ENTRY]]])),
      listClassifiedIds: () => Effect.succeed(new Set<string>()),
      listLowConfidence: () => Effect.succeed([]),
    };
    const index: EmbeddingIndex = {
      getVector: () => Effect.succeed(null),
      search: () => Effect.succeed([]),
      searchWithin: () => Effect.succeed([]),
      size: () => Effect.succeed(0),
    };
    const profiles: ArchetypeProfileQueries = {
      listAll: () =>
        Effect.succeed([
          makeProfile({
            coreCards: [{ avgCopies: 4, category: "trainer", name: "Repair Directive", weightedInclusion: 0.5 }],
            totalWeightedLists: 10,
          }),
        ]),
    };
    const repository: CardRepository = {
      getAllSets: () => Effect.die("not used"),
      getAllStandardCardNames: () => Effect.succeed(["Repair Directive", "Literal Heal"]),
      getCard: () => Effect.die("not used"),
      getCardsByName: () => Effect.die("not used"),
      getSetByLiveCode: () => Effect.die("not used"),
      getStandardPrintsByName: () => Effect.die("not used"),
    };
    const search = makeCardFunctionSearch({
      cards, functions, index, parser: PARSER, profiles, repository, vertex: VERTEX,
    });

    const results = await Effect.runPromise(
      search.search({ text: "heal damage" }),
    );

    // Both match the function equally; the play-rate tie-break must surface the
    // staple ("Repair Directive") above the niche card that literally says heal.
    expect(results.map((r) => r.name)).toEqual(["Repair Directive", "Literal Heal"]);
  });

  it("excludes cards whose name has no Standard-legal printing", async () => {
    const repository: CardRepository = {
      getAllSets: () => Effect.die("not used"),
      getAllStandardCardNames: () => Effect.succeed(["Jumbo Ice Cream"]),
      getCard: () => Effect.die("not used"),
      getCardsByName: () => Effect.die("not used"),
      getSetByLiveCode: () => Effect.die("not used"),
      getStandardPrintsByName: () => Effect.die("not used"),
    };
    const search = makeCardFunctionSearch({
      cards: CARD_SEARCH, functions: FUNCTIONS, index: INDEX, parser: PARSER, profiles: PROFILES, repository, vertex: VERTEX,
    });

    const results = await Effect.runPromise(
      search.search({ text: "what heals damage" }),
    );

    expect(results.map((r) => r.name)).not.toContain("Random Attacker");
  });

  it("excludes an old printing of a legal name", async () => {
    const oldPrint = { ...HEAL_CARD, docId: "OLD-001", name: "Switch", regulationMark: "E", setName: "Battle Styles" };
    const cards: CardSearch = {
      getByDocId: () => Effect.succeed(oldPrint),
      getByRef: () => Effect.succeed(null),
      getByRefs: () => Effect.succeed([]),
      listStandard: () => Effect.succeed([]),
      searchByToken: () => Effect.succeed([]),
      searchByTokens: () => Effect.succeed([oldPrint]),
    };
    const functions: CardFunctionQueries = {
      findByFunction: () => Effect.succeed(["OLD-001"]),
      getForCard: () => Effect.succeed(null),
      getForCards: () => Effect.succeed(new Map([["OLD-001", [HEAL_ENTRY]]])),
      listClassifiedIds: () => Effect.succeed(new Set<string>()),
      listLowConfidence: () => Effect.succeed([]),
    };
    const repository: CardRepository = {
      getAllSets: () => Effect.die("not used"),
      getAllStandardCardNames: () => Effect.succeed(["Switch"]), // name IS legal
      getCard: () => Effect.die("not used"),
      getCardsByName: () => Effect.die("not used"),
      getSetByLiveCode: () => Effect.die("not used"),
      getStandardPrintsByName: () => Effect.die("not used"),
    };
    const search = makeCardFunctionSearch({
      cards, functions, index: INDEX, parser: PARSER, profiles: PROFILES, repository, vertex: VERTEX,
    });

    const results = await Effect.runPromise(
      search.search({ functions: [{ function: "heal" }] }),
    );

    expect(results).toHaveLength(0); // legal name, but reg E print → excluded
  });

  it("degrades to sparse+dense when the parser fails", async () => {
    const failingParser: CardFunctionQueryParser = {
      parse: () => Effect.fail(new CardFunctionParseError({ message: "boom" })),
    };
    const search = makeCardFunctionSearch({
      cards: CARD_SEARCH, functions: FUNCTIONS, index: INDEX, parser: failingParser, profiles: PROFILES, repository: REPOSITORY, vertex: VERTEX,
    });

    const results = await Effect.runPromise(
      search.search({ text: "heal damage" }),
    );

    expect(results.map((r) => r.cardId)).toContain("SSP-076");
  });

  it("dedupes printings to one result per name", async () => {
    const switchE = { ...HEAL_CARD, docId: "OLD-001", name: "Switch", regulationMark: "E", setName: "Battle Styles" };
    const switchH = { ...HEAL_CARD, docId: "NEW-001", name: "Switch", regulationMark: "H", setName: "Scarlet & Violet" };
    const cards: CardSearch = {
      getByDocId: (id) => Effect.succeed(id === "OLD-001" ? switchE : switchH),
      getByRef: () => Effect.succeed(null),
      getByRefs: () => Effect.succeed([]),
      listStandard: () => Effect.succeed([]),
      searchByToken: () => Effect.succeed([]),
      searchByTokens: () => Effect.succeed([]),
    };
    const functions: CardFunctionQueries = {
      findByFunction: () => Effect.succeed(["OLD-001", "NEW-001"]),
      getForCard: () => Effect.succeed(null),
      getForCards: () => Effect.succeed(new Map([["NEW-001", [HEAL_ENTRY]], ["OLD-001", [HEAL_ENTRY]]])),
      listClassifiedIds: () => Effect.succeed(new Set<string>()),
      listLowConfidence: () => Effect.succeed([]),
    };
    const repository: CardRepository = {
      getAllSets: () => Effect.die("not used"),
      getAllStandardCardNames: () => Effect.succeed(["Switch"]),
      getCard: () => Effect.die("not used"),
      getCardsByName: () => Effect.die("not used"),
      getSetByLiveCode: () => Effect.die("not used"),
      getStandardPrintsByName: () => Effect.die("not used"),
    };
    const search = makeCardFunctionSearch({
      cards, functions, index: INDEX, parser: PARSER, profiles: PROFILES, repository, vertex: VERTEX,
    });

    const results = await Effect.runPromise(
      search.search({ functions: [{ function: "heal" }] }),
    );

    expect(results).toHaveLength(1);
    expect(results[0]?.regulationMark).toBe("H");
  });

  it("does not match a lock entry whose target differs", async () => {
    const lockItemEntry: CardFunctionEntry = {
      confidence: 0.9,
      function: "lock",
      primary: true,
      scope: null,
      source: "attack",
      strength: 0.9,
      target: "item",
    };
    const functions: CardFunctionQueries = {
      findByFunction: () => Effect.succeed(["SSP-076"]),
      getForCard: () => Effect.succeed(null),
      getForCards: () => Effect.succeed(new Map([["SSP-076", [lockItemEntry]]])),
      listClassifiedIds: () => Effect.succeed(new Set<string>()),
      listLowConfidence: () => Effect.succeed([]),
    };
    const parser: CardFunctionQueryParser = {
      parse: () => Effect.succeed({ attributes: {}, freeTextForVector: "retreat lock", functions: [{ function: "lock", target: "retreat" }], tilt: "structured" }),
    };
    const search = makeCardFunctionSearch({
      cards: CARD_SEARCH, functions, index: INDEX, parser, profiles: PROFILES, repository: REPOSITORY, vertex: VERTEX,
    });

    const results = await Effect.runPromise(search.search({ text: "retreat lock" }));

    expect(results).toHaveLength(0);
  });

  it("matches a lock entry whose target matches", async () => {
    const lockRetreatEntry: CardFunctionEntry = {
      confidence: 0.9,
      function: "lock",
      primary: true,
      scope: null,
      source: "attack",
      strength: 0.9,
      target: "retreat",
    };
    const functions: CardFunctionQueries = {
      findByFunction: () => Effect.succeed(["SSP-076"]),
      getForCard: () => Effect.succeed(null),
      getForCards: () => Effect.succeed(new Map([["SSP-076", [lockRetreatEntry]]])),
      listClassifiedIds: () => Effect.succeed(new Set<string>()),
      listLowConfidence: () => Effect.succeed([]),
    };
    const parser: CardFunctionQueryParser = {
      parse: () => Effect.succeed({ attributes: {}, freeTextForVector: "retreat lock", functions: [{ function: "lock", target: "retreat" }], tilt: "structured" }),
    };
    const search = makeCardFunctionSearch({
      cards: CARD_SEARCH, functions, index: INDEX, parser, profiles: PROFILES, repository: REPOSITORY, vertex: VERTEX,
    });

    const results = await Effect.runPromise(search.search({ text: "retreat lock" }));

    expect(results.map((r) => r.cardId)).toEqual(["SSP-076"]);
  });

  it("matches a lock entry with a null target (generic fallback)", async () => {
    const lockGenericEntry: CardFunctionEntry = {
      confidence: 0.9,
      function: "lock",
      primary: true,
      scope: null,
      source: "attack",
      strength: 0.9,
      target: null,
    };
    const functions: CardFunctionQueries = {
      findByFunction: () => Effect.succeed(["SSP-076"]),
      getForCard: () => Effect.succeed(null),
      getForCards: () => Effect.succeed(new Map([["SSP-076", [lockGenericEntry]]])),
      listClassifiedIds: () => Effect.succeed(new Set<string>()),
      listLowConfidence: () => Effect.succeed([]),
    };
    const parser: CardFunctionQueryParser = {
      parse: () => Effect.succeed({ attributes: {}, freeTextForVector: "item lock", functions: [{ function: "lock", target: "item" }], tilt: "structured" }),
    };
    const search = makeCardFunctionSearch({
      cards: CARD_SEARCH, functions, index: INDEX, parser, profiles: PROFILES, repository: REPOSITORY, vertex: VERTEX,
    });

    const results = await Effect.runPromise(search.search({ text: "item lock" }));

    expect(results.map((r) => r.cardId)).toEqual(["SSP-076"]);
  });

  it("matches a lock entry whose target differs only in case", async () => {
    const lockEntry: CardFunctionEntry = {
      confidence: 0.9,
      function: "lock",
      primary: true,
      scope: null,
      source: "attack",
      strength: 0.9,
      target: "Item",
    };
    const functions: CardFunctionQueries = {
      findByFunction: () => Effect.succeed(["SSP-076"]),
      getForCard: () => Effect.succeed(null),
      getForCards: () => Effect.succeed(new Map([["SSP-076", [lockEntry]]])),
      listClassifiedIds: () => Effect.succeed(new Set<string>()),
      listLowConfidence: () => Effect.succeed([]),
    };
    const parser: CardFunctionQueryParser = {
      parse: () => Effect.succeed({ attributes: {}, freeTextForVector: "item lock", functions: [{ function: "lock", target: "item" }], tilt: "structured" }),
    };
    const search = makeCardFunctionSearch({
      cards: CARD_SEARCH, functions, index: INDEX, parser, profiles: PROFILES, repository: REPOSITORY, vertex: VERTEX,
    });

    const results = await Effect.runPromise(search.search({ text: "item lock" }));

    expect(results.map((r) => r.cardId)).toEqual(["SSP-076"]);
  });

  it("yields no structured match for an unclassified candidate (no lazy classification)", async () => {
    const noEntries: CardFunctionQueries = {
      findByFunction: () => Effect.succeed(["SSP-076"]),
      getForCard: () => Effect.succeed(null),
      getForCards: () => Effect.succeed(new Map()),
      listClassifiedIds: () => Effect.succeed(new Set<string>()),
      listLowConfidence: () => Effect.succeed([]),
    };
    const search = makeCardFunctionSearch({
      cards: CARD_SEARCH, functions: noEntries, index: INDEX, parser: PARSER, profiles: PROFILES, repository: REPOSITORY, vertex: VERTEX,
    });

    const results = await Effect.runPromise(search.search({ text: "what heals damage" }));

    expect(results).toHaveLength(0);
  });

  it("caches the parser and embedding across identical queries", async () => {
    let parseCalls = 0;
    let embedCalls = 0;
    const parser: CardFunctionQueryParser = {
      parse: (text) => {
        parseCalls += 1;
        return Effect.succeed({ attributes: {}, freeTextForVector: text, functions: [{ function: "heal" }], tilt: "structured" });
      },
    };
    const vertex: VertexAiService = {
      embedBatch: () => Effect.succeed([]),
      embedText: () => {
        embedCalls += 1;
        return Effect.succeed([1, 0, 0]);
      },
      generateContent: () => Effect.succeed(""),
      generateJson: () => Effect.succeed({}),
    };
    const search = makeCardFunctionSearch({
      cards: CARD_SEARCH, functions: FUNCTIONS, index: INDEX, parser, profiles: PROFILES, repository: REPOSITORY, vertex,
    });

    await Effect.runPromise(search.search({ text: "what heals damage" }));
    await Effect.runPromise(search.search({ text: "what heals damage" }));

    expect(parseCalls).toBe(1);
    expect(embedCalls).toBe(1);
  });

  it("retries a failed parse on the next query instead of caching the failure", async () => {
    let calls = 0;
    const parser: CardFunctionQueryParser = {
      parse: () => {
        calls += 1;
        if (calls === 1) return Effect.fail(new CardFunctionParseError({ message: "transient" }));
        return Effect.succeed({ attributes: {}, freeTextForVector: "heal damage", functions: [{ function: "heal" }], tilt: "structured" });
      },
    };
    const search = makeCardFunctionSearch({
      cards: CARD_SEARCH, functions: FUNCTIONS, index: INDEX, parser, profiles: PROFILES, repository: REPOSITORY, vertex: VERTEX,
    });

    await Effect.runPromise(search.search({ text: "heal damage" }));
    await Effect.runPromise(search.search({ text: "heal damage" }));

    expect(calls).toBe(2);
  });

  it("retries a failed embed on the next query instead of caching the failure", async () => {
    let calls = 0;
    const vertex: VertexAiService = {
      embedBatch: () => Effect.succeed([]),
      embedText: () => {
        calls += 1;
        if (calls === 1) return Effect.fail(new VertexAiError({ message: "transient" }));
        return Effect.succeed([1, 0, 0]);
      },
      generateContent: () => Effect.succeed(""),
      generateJson: () => Effect.succeed({}),
    };
    const search = makeCardFunctionSearch({
      cards: CARD_SEARCH, functions: FUNCTIONS, index: INDEX, parser: PARSER, profiles: PROFILES, repository: REPOSITORY, vertex,
    });

    await Effect.runPromise(search.search({ text: "heal damage" }));
    await Effect.runPromise(search.search({ text: "heal damage" }));

    expect(calls).toBe(2);
  });

  it("memoizes the search service across separate provides", async () => {
    const deps = Layer.mergeAll(
      Layer.succeed(CardSearch, CARD_SEARCH),
      Layer.succeed(CardFunctionQueries, FUNCTIONS),
      Layer.succeed(EmbeddingIndex, INDEX),
      Layer.succeed(ArchetypeProfileQueries, PROFILES),
      Layer.succeed(CardFunctionQueryParser, PARSER),
      Layer.succeed(VertexAiService, VERTEX),
      Layer.succeed(CardRepository, REPOSITORY),
    );
    const live = CardFunctionSearchLayer.pipe(Layer.provide(deps));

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
