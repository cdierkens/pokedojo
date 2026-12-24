import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import type { VertexAiService } from "../llm/vertex.js";
import type { CardSearch, CardSearchResult } from "./card-search.js";

import { makeCardFunctionClassifier } from "./card-function-classifier-firestore.js";

function makeCard(cardId: string): CardSearchResult {
  return {
    abilities: null,
    attacks: null,
    category: "trainer",
    dexId: null,
    docId: cardId,
    effect: "Attach an Energy from your discard pile to 1 of your Benched Pokémon.",
    energyType: null,
    evolveFrom: null,
    hp: null,
    image: null,
    liveCode: null,
    localId: null,
    name: "Dark Patch",
    rarity: null,
    regulationMark: "G",
    resistances: null,
    retreat: null,
    searchTokens: [],
    setId: null,
    setName: "Scarlet & Violet",
    stage: null,
    subtypes: null,
    suffix: null,
    trainerType: "Item",
    types: null,
    weaknesses: null,
  };
}

function makeMockDb(docs: Record<string, Record<string, unknown>>) {
  return {
    collection: (name: string) => ({
      doc: (id: string) => ({
        get: async () => {
          const data = docs[`${name}/${id}`];
          return { data: () => data, exists: !!data };
        },
        set: async (data: Record<string, unknown>) => {
          docs[`${name}/${id}`] = data;
        },
      }),
    }),
    docs,
  };
}

const CARD_SEARCH_FAKE: CardSearch = {
  getByDocId: (id) => Effect.succeed(makeCard(id)),
  getByRef: () => Effect.succeed(null),
  getByRefs: () => Effect.succeed([]),
  listBasicEnergy: () => Effect.succeed([]),
  listStandard: () => Effect.succeed([]),
  searchByToken: () => Effect.succeed([]),
  searchByTokens: () => Effect.succeed([]),
};

const VERTEX_FAKE: VertexAiService = {
  embedBatch: () => Effect.succeed([]),
  embedText: () => Effect.succeed([]),
  generateContent: () => Effect.succeed(""),
  generateJson: () =>
    Effect.succeed({
      entries: [
        { confidence: 0.85, function: "accel", scope: "generic", source: "item", strength: 0.9, target: "energy" },
        { confidence: 0.8, function: "recover", scope: "to-hand", source: "item", strength: 0.6, target: "energy" },
      ],
    }),
};

describe("CardFunctionClassifier", () => {
  it("returns cached entries without calling the LLM", async () => {
    const db = makeMockDb({
      "card_functions/SSP-076": {
        cardId: "SSP-076",
        classifiedAt: "2026-08-18T00:00:00Z",
        classifiedBy: "llm",
        entries: [{ confidence: 0.85, function: "accel", primary: true, scope: "generic", source: "supporter", strength: 0.9, target: "energy" }],
        functions: ["accel"],
      },
    });
    let llmCalled = false;
    const vertex: VertexAiService = {
      embedBatch: () => Effect.succeed([]),
      embedText: () => Effect.succeed([]),
      generateContent: () => Effect.succeed(""),
      generateJson: () => {
        llmCalled = true;
        return Effect.succeed({ entries: [] });
      },
    };
    const classifier = makeCardFunctionClassifier(db, CARD_SEARCH_FAKE, vertex);

    const result = await Effect.runPromise(classifier.classify("SSP-076"));
    expect(result).toHaveLength(1);
    expect(llmCalled).toBe(false);
  });

  it("classifies on miss and writes cache", async () => {
    const db = makeMockDb({});
    const classifier = makeCardFunctionClassifier(db, CARD_SEARCH_FAKE, VERTEX_FAKE);

    const result = await Effect.runPromise(classifier.classify("SSP-076"));

    expect(result).toHaveLength(2);
    const primaries = result.filter((e) => e.primary);
    expect(primaries).toHaveLength(1);
    expect(primaries[0]?.function).toBe("accel");

    const written = db.docs["card_functions/SSP-076"];
    const entries = written?.entries;
    expect(Array.isArray(entries) ? entries : []).toHaveLength(2);
  });

  it("clamps strength and confidence to [0,1]", async () => {
    const vertex: VertexAiService = {
      embedBatch: () => Effect.succeed([]),
      embedText: () => Effect.succeed([]),
      generateContent: () => Effect.succeed(""),
      generateJson: () =>
        Effect.succeed({
          entries: [{ confidence: 2, function: "accel", scope: null, source: "supporter", strength: 3, target: null }],
        }),
    };
    const classifier = makeCardFunctionClassifier(makeMockDb({}), CARD_SEARCH_FAKE, vertex);

    const result = await Effect.runPromise(classifier.classify("SSP-076"));
    expect(result[0]?.strength).toBe(1);
    expect(result[0]?.confidence).toBe(1);
  });

  it("fails with CardFunctionClassifyError when the card is not found", async () => {
    const noCard: CardSearch = {
      getByDocId: () => Effect.succeed(null),
      getByRef: () => Effect.succeed(null),
      getByRefs: () => Effect.succeed([]),
      listBasicEnergy: () => Effect.succeed([]),
  listStandard: () => Effect.succeed([]),
      searchByToken: () => Effect.succeed([]),
      searchByTokens: () => Effect.succeed([]),
    };
    const classifier = makeCardFunctionClassifier(makeMockDb({}), noCard, VERTEX_FAKE);

    const result = await Effect.runPromise(
      classifier.classify("NOPE-001").pipe(Effect.either),
    );
    expect(result._tag).toBe("Left");
    if (result._tag === "Left") {
      expect(result.left._tag).toBe("CardFunctionClassifyError");
    }
  });

  it("drops entries with an unknown verb from the LLM response", async () => {
    const vertex: VertexAiService = {
      embedBatch: () => Effect.succeed([]),
      embedText: () => Effect.succeed([]),
      generateContent: () => Effect.succeed(""),
      generateJson: () =>
        Effect.succeed({
          entries: [
            { confidence: 0.9, function: "accel", scope: null, source: "supporter", strength: 0.9, target: null },
            { confidence: 0.9, function: "not-a-verb", scope: null, source: "supporter", strength: 0.9, target: null },
          ],
        }),
    };
    const classifier = makeCardFunctionClassifier(makeMockDb({}), CARD_SEARCH_FAKE, vertex);

    const result = await Effect.runPromise(classifier.classify("SSP-076"));
    expect(result).toHaveLength(1);
    expect(result[0]?.function).toBe("accel");
  });

  it("drops entries whose source is invalid for the verb", async () => {
    const vertex: VertexAiService = {
      embedBatch: () => Effect.succeed([]),
      embedText: () => Effect.succeed([]),
      generateContent: () => Effect.succeed(""),
      generateJson: () =>
        Effect.succeed({
          entries: [
            { confidence: 0.9, function: "accel", scope: null, source: "supporter", strength: 0.9, target: null },
            { confidence: 0.9, function: "gust", scope: null, source: "energy", strength: 0.9, target: null },
            { confidence: 0.9, function: "snipe", scope: null, source: "supporter", strength: 0.9, target: null },
          ],
        }),
    };
    const classifier = makeCardFunctionClassifier(makeMockDb({}), CARD_SEARCH_FAKE, vertex);

    const result = await Effect.runPromise(classifier.classify("SSP-076"));
    expect(result.map((e) => e.function)).toEqual(["accel"]);
  });

  it("drops entries whose target is invalid for the verb", async () => {
    const vertex: VertexAiService = {
      embedBatch: () => Effect.succeed([]),
      embedText: () => Effect.succeed([]),
      generateContent: () => Effect.succeed(""),
      generateJson: () =>
        Effect.succeed({
          entries: [
            { confidence: 0.9, function: "lock", scope: null, source: "attack", strength: 0.9, target: "item" },
            { confidence: 0.9, function: "lock", scope: null, source: "attack", strength: 0.9, target: "energy" },
            { confidence: 0.9, function: "gust", scope: null, source: "supporter", strength: 0.9, target: "opponent-pokemon" },
            { confidence: 0.9, function: "accel", scope: null, source: "supporter", strength: 0.9, target: null },
          ],
        }),
    };
    const classifier = makeCardFunctionClassifier(makeMockDb({}), CARD_SEARCH_FAKE, vertex);

    const result = await Effect.runPromise(classifier.classify("SSP-076"));
    expect(result.map((e) => e.function)).toEqual(["lock", "gust", "accel"]);
    expect(result.find((e) => e.function === "lock")?.target).toBe("item");
  });

  it("injects the taxonomy definitions into the classifier prompt", async () => {
    let systemPrompt = "";
    const vertex: VertexAiService = {
      embedBatch: () => Effect.succeed([]),
      embedText: () => Effect.succeed([]),
      generateContent: () => Effect.succeed(""),
      generateJson: (opts) => {
        systemPrompt = opts.systemPrompt ?? "";
        return Effect.succeed({ entries: [] });
      },
    };
    const classifier = makeCardFunctionClassifier(makeMockDb({}), CARD_SEARCH_FAKE, vertex);

    await Effect.runPromise(classifier.classify("SSP-076"));
    expect(systemPrompt).toContain("Force an opponent");
    expect(systemPrompt).toContain("Pokémon ex");
    expect(systemPrompt).toContain("retreat cost");
    expect(systemPrompt).toContain("SINGLE targeted");
    expect(systemPrompt).toContain("YOUR OWN Active");
    expect(systemPrompt).toContain("(targets: item, ability, retreat, attack, tool, supporter)");
  });

  it("keeps stadium retreat-cost reduction as pivot", async () => {
    const vertex: VertexAiService = {
      embedBatch: () => Effect.succeed([]),
      embedText: () => Effect.succeed([]),
      generateContent: () => Effect.succeed(""),
      generateJson: () =>
        Effect.succeed({
          entries: [
            { confidence: 0.9, function: "pivot", scope: "retreat-cost", source: "stadium", strength: 0.85, target: "own-pokemon" },
          ],
        }),
    };
    const classifier = makeCardFunctionClassifier(makeMockDb({}), CARD_SEARCH_FAKE, vertex);

    const result = await Effect.runPromise(classifier.classify("SSP-076"));

    expect(result.map((e) => e.function)).toEqual(["pivot"]);
  });

  it("normalizes literal null strings from LLM relation fields", async () => {
    const vertex: VertexAiService = {
      embedBatch: () => Effect.succeed([]),
      embedText: () => Effect.succeed([]),
      generateContent: () => Effect.succeed(""),
      generateJson: () =>
        Effect.succeed({
          entries: [
            { confidence: 0.9, function: "tutor", scope: "null", source: "supporter", strength: 0.85, target: "null" },
          ],
        }),
    };
    const classifier = makeCardFunctionClassifier(makeMockDb({}), CARD_SEARCH_FAKE, vertex);

    const result = await Effect.runPromise(classifier.classify("SSP-076"));

    expect(result[0]?.scope).toBeNull();
    expect(result[0]?.target).toBeNull();
  });

  it("reclassify re-classifies a cached llm card and writes back", async () => {
    const db = makeMockDb({
      "card_functions/SSP-076": {
        cardId: "SSP-076",
        classifiedAt: "2026-08-18T00:00:00Z",
        classifiedBy: "llm",
        entries: [{ confidence: 0.9, function: "accel", primary: true, scope: "generic", source: "supporter", strength: 0.9, target: "energy" }],
        functions: ["accel"],
      },
    });
    let llmCalls = 0;
    const vertex: VertexAiService = {
      embedBatch: () => Effect.succeed([]),
      embedText: () => Effect.succeed([]),
      generateContent: () => Effect.succeed(""),
      generateJson: () => {
        llmCalls += 1;
        return Effect.succeed({
          entries: [
            { confidence: 0.9, function: "snipe", scope: "counters", source: "attack", strength: 0.9, target: "opponent-bench-pokemon" },
          ],
        });
      },
    };
    const classifier = makeCardFunctionClassifier(db, CARD_SEARCH_FAKE, vertex);

    const result = await Effect.runPromise(classifier.reclassify("SSP-076"));
    expect(llmCalls).toBe(1);
    expect(result.map((e) => e.function)).toEqual(["snipe"]);
    expect(db.docs["card_functions/SSP-076"]?.classifiedBy).toBe("llm");
  });

  it("reclassify returns manual docs unchanged without calling the LLM", async () => {
    const db = makeMockDb({
      "card_functions/SSP-076": {
        cardId: "SSP-076",
        classifiedAt: "2026-08-18T00:00:00Z",
        classifiedBy: "manual",
        entries: [{ confidence: 1, function: "gust", primary: true, scope: "bench-to-active", source: "supporter", strength: 0.95, target: "opponent-pokemon" }],
        functions: ["gust"],
      },
    });
    let llmCalled = false;
    const vertex: VertexAiService = {
      embedBatch: () => Effect.succeed([]),
      embedText: () => Effect.succeed([]),
      generateContent: () => Effect.succeed(""),
      generateJson: () => {
        llmCalled = true;
        return Effect.succeed({ entries: [] });
      },
    };
    const classifier = makeCardFunctionClassifier(db, CARD_SEARCH_FAKE, vertex);

    const result = await Effect.runPromise(classifier.reclassify("SSP-076"));
    expect(llmCalled).toBe(false);
    expect(result.map((e) => e.function)).toEqual(["gust"]);
  });

  it("fails closed on a malformed cached doc instead of overwriting it", async () => {
    const db = makeMockDb({
      "card_functions/SSP-076": {
        cardId: "SSP-076",
        classifiedAt: "2026-08-18T00:00:00Z",
        classifiedBy: "manual",
        functions: ["gust"], // missing `entries` → schema decode fails
      },
    });
    let llmCalled = false;
    const vertex: VertexAiService = {
      embedBatch: () => Effect.succeed([]),
      embedText: () => Effect.succeed([]),
      generateContent: () => Effect.succeed(""),
      generateJson: () => {
        llmCalled = true;
        return Effect.succeed({ entries: [] });
      },
    };
    const classifier = makeCardFunctionClassifier(db, CARD_SEARCH_FAKE, vertex);

    const result = await Effect.runPromise(classifier.classify("SSP-076").pipe(Effect.either));
    expect(result._tag).toBe("Left");
    expect(llmCalled).toBe(false);
  });
});
