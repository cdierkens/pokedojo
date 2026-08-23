import type { CardRepository } from "@pokedojo/logic";
import type { CardFunctionEntry } from "@pokedojo/types";

import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import type { EmbeddingIndex } from "../embeddings/embedding-index.js";
import type { VertexAiService } from "../llm/vertex.js";
import type { ArchetypeProfileQueries } from "./archetype-profiles.js";
import type { CardFunctionClassifier } from "./card-function-classifier.js";
import type { CardFunctionQueryParser } from "./card-function-parser.js";
import type { CardFunctionQueries } from "./card-functions.js";
import type { CardSearch } from "./card-search.js";

import { EmbeddingIndexError } from "../embeddings/embedding-index.js";
import { CardFunctionParseError } from "./card-function-parser.js";
import { makeCardFunctionSearch } from "./card-function-search-live.js";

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
  hp: null, name: "Jumbo Ice Cream", regulationMark: "H", retreat: null, searchTokens: ["heal", "100", "damage", "active", "pokemon"],
  setName: "Surging Sparks", stage: null, suffix: null, trainerType: "Item", types: null,
  weaknesses: null,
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
  searchByToken: () => Effect.succeed([]),
  searchByTokens: () => Effect.succeed([HEAL_CARD]),
};

const FUNCTIONS: CardFunctionQueries = {
  findByFunction: (fn) => Effect.succeed(fn === "heal" ? ["SSP-076"] : []),
  getForCard: () => Effect.succeed(null),
  getForCards: () => Effect.succeed(new Map([["SSP-076", [HEAL_ENTRY]]])),
  listLowConfidence: () => Effect.succeed([]),
};

const INDEX: EmbeddingIndex = {
  getVector: () => Effect.succeed(null),
  search: () => Effect.succeed([{ cardId: "SSP-200", score: 0.9 }, { cardId: "SSP-076", score: 0.6 }]),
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

const CLASSIFIER: CardFunctionClassifier = {
  classify: () => Effect.succeed([HEAL_ENTRY]),
  classifyMany: (ids) => {
    const map = new Map<string, readonly CardFunctionEntry[]>();
    for (const id of ids) if (id === "SSP-076") map.set(id, [HEAL_ENTRY]);
    return Effect.succeed(map);
  },
  reclassify: () => Effect.succeed([HEAL_ENTRY]),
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
      classifier: CLASSIFIER,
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
      cards: CARD_SEARCH, classifier: CLASSIFIER, functions: FUNCTIONS, index: INDEX, parser: PARSER, profiles: PROFILES, repository: REPOSITORY, vertex: VERTEX,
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
      searchByToken: () => Effect.succeed([]),
      searchByTokens: () => Effect.succeed([capCard]),
    };
    const functions: CardFunctionQueries = {
      findByFunction: () => Effect.succeed(["SSP-076"]),
      getForCard: () => Effect.succeed(null),
      getForCards: () => Effect.succeed(new Map([["SSP-076", [HEAL_ENTRY]]])),
      listLowConfidence: () => Effect.succeed([]),
    };
    const search = makeCardFunctionSearch({
      cards, classifier: CLASSIFIER, functions, index: INDEX, parser: PARSER, profiles: PROFILES, repository: REPOSITORY, vertex: VERTEX,
    });

    const results = await Effect.runPromise(
      search.search({
        attributes: { category: "trainer", stage: "basic", type: "psychic" },
        functions: [{ function: "heal" }],
      }),
    );

    expect(results.map((r) => r.cardId)).toEqual(["SSP-076"]);
  });

  it("degrades gracefully when the dense index fails", async () => {
    const failingIndex: EmbeddingIndex = {
      getVector: () => Effect.fail(new EmbeddingIndexError({ message: "blob missing" })),
      search: () => Effect.fail(new EmbeddingIndexError({ message: "blob missing" })),
      size: () => Effect.fail(new EmbeddingIndexError({ message: "blob missing" })),
    };
    const search = makeCardFunctionSearch({
      cards: CARD_SEARCH, classifier: CLASSIFIER, functions: FUNCTIONS, index: failingIndex, parser: PARSER, profiles: PROFILES, repository: REPOSITORY, vertex: VERTEX,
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
      cards, classifier: CLASSIFIER, functions: FUNCTIONS, index: INDEX, parser: emptyFreeParser, profiles: PROFILES, repository: REPOSITORY, vertex,
    });

    await Effect.runPromise(search.search({ text: "heal active damage" }));

    expect(embedded).toBe("heal active damage");
    expect(searched).toEqual(["heal", "active", "damage"]);
  });

  it("breaks score ties by regulation mark (newest first)", async () => {
    const healCardI = { ...HEAL_CARD, docId: "SSP-077", name: "Newer Heal", regulationMark: "I" };
    const cards: CardSearch = {
      getByDocId: (id) => Effect.succeed(id === "SSP-076" ? HEAL_CARD : healCardI),
      searchByToken: () => Effect.succeed([]),
      searchByTokens: () => Effect.succeed([]),
    };
    const functions: CardFunctionQueries = {
      findByFunction: () => Effect.succeed(["SSP-076", "SSP-077"]),
      getForCard: () => Effect.succeed(null),
      getForCards: () => Effect.succeed(new Map([["SSP-076", [HEAL_ENTRY]], ["SSP-077", [HEAL_ENTRY]]])),
      listLowConfidence: () => Effect.succeed([]),
    };
    const search = makeCardFunctionSearch({
      cards, classifier: CLASSIFIER, functions, index: INDEX, parser: PARSER, profiles: PROFILES, repository: REPOSITORY, vertex: VERTEX,
    });

    const results = await Effect.runPromise(
      search.search({ functions: [{ function: "heal" }] }),
    );

    // Identical fused scores; the tie-break prefers the newest regulation mark.
    expect(results.map((r) => r.cardId)).toEqual(["SSP-077", "SSP-076"]);
  });

  it("classifies unclassified candidates on demand", async () => {
    const noEntries: CardFunctionQueries = {
      findByFunction: () => Effect.succeed([]),
      getForCard: () => Effect.succeed(null),
      getForCards: () => Effect.succeed(new Map()),
      listLowConfidence: () => Effect.succeed([]),
    };
    const search = makeCardFunctionSearch({
      cards: CARD_SEARCH, classifier: CLASSIFIER, functions: noEntries, index: INDEX, parser: PARSER, profiles: PROFILES, repository: REPOSITORY, vertex: VERTEX,
    });

    const results = await Effect.runPromise(
      search.search({ text: "what heals damage" }),
    );

    // No pre-classified entries, so the search lazily classifies SSP-076.
    expect(results.map((r) => r.cardId)).toContain("SSP-076");
    expect(results.find((r) => r.cardId === "SSP-076")?.matchedEntries.map((e) => e.function)).toContain("heal");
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
      cards: CARD_SEARCH, classifier: CLASSIFIER, functions: FUNCTIONS, index: INDEX, parser: PARSER, profiles: PROFILES, repository, vertex: VERTEX,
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
      searchByToken: () => Effect.succeed([]),
      searchByTokens: () => Effect.succeed([oldPrint]),
    };
    const functions: CardFunctionQueries = {
      findByFunction: () => Effect.succeed(["OLD-001"]),
      getForCard: () => Effect.succeed(null),
      getForCards: () => Effect.succeed(new Map([["OLD-001", [HEAL_ENTRY]]])),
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
      cards, classifier: CLASSIFIER, functions, index: INDEX, parser: PARSER, profiles: PROFILES, repository, vertex: VERTEX,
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
      cards: CARD_SEARCH, classifier: CLASSIFIER, functions: FUNCTIONS, index: INDEX, parser: failingParser, profiles: PROFILES, repository: REPOSITORY, vertex: VERTEX,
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
      searchByToken: () => Effect.succeed([]),
      searchByTokens: () => Effect.succeed([]),
    };
    const functions: CardFunctionQueries = {
      findByFunction: () => Effect.succeed(["OLD-001", "NEW-001"]),
      getForCard: () => Effect.succeed(null),
      getForCards: () => Effect.succeed(new Map([["NEW-001", [HEAL_ENTRY]], ["OLD-001", [HEAL_ENTRY]]])),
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
      cards, classifier: CLASSIFIER, functions, index: INDEX, parser: PARSER, profiles: PROFILES, repository, vertex: VERTEX,
    });

    const results = await Effect.runPromise(
      search.search({ functions: [{ function: "heal" }] }),
    );

    expect(results).toHaveLength(1);
    expect(results[0]?.regulationMark).toBe("H");
  });
});
