import { isSourceAllowedForVerb, splitCardDocId } from "@pokedojo/logic";
import { CardFunctionEntrySchema } from "@pokedojo/types";
import { Schema } from "effect";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import type { VertexAiService } from "../llm/vertex.js";
import type { CardSearch, CardSearchResult } from "../queries/card-search.js";

import { makeCardFunctionClassifier } from "../queries/card-function-classifier-firestore.js";
import { MANUAL_FUNCTION_SEED } from "./card-functions-manual.js";

function makeCard(cardId: string): CardSearchResult {
  return {
    abilities: null,
    attacks: null,
    category: "trainer",
    dexId: null,
    docId: cardId,
    effect: null,
    energyType: null,
    evolveFrom: null,
    hp: null,
    image: null,
    liveCode: null,
    localId: null,
    name: "Card",
    rarity: null,
    regulationMark: null,
    resistances: null,
    retreat: null,
    searchTokens: [],
    setId: null,
    setName: "",
    stage: null,
    subtypes: null,
    suffix: null,
    trainerType: null,
    types: null,
    weaknesses: null,
  };
}

const CARD_SEARCH_FAKE: CardSearch = {
  getByDocId: (id) => Effect.succeed(makeCard(id)),
  getByRef: () => Effect.succeed(null),
  getByRefs: () => Effect.succeed([]),
  listStandard: () => Effect.succeed([]),
  listBasicEnergy: () => Effect.succeed([]),
  searchByToken: () => Effect.succeed([]),
  searchByTokens: () => Effect.succeed([]),
};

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

const NOOP_VERTEX: VertexAiService = {
  embedBatch: () => Effect.succeed([]),
  embedText: () => Effect.succeed([]),
  generateContent: () => Effect.succeed(""),
  generateJson: () => Effect.succeed({ entries: [] }),
};

describe("MANUAL_FUNCTION_SEED", () => {
  it("is non-empty and keyed by card docId", () => {
    expect(MANUAL_FUNCTION_SEED.size).toBeGreaterThan(0);
    for (const docId of MANUAL_FUNCTION_SEED.keys()) {
      expect(splitCardDocId(docId)?.tcgdexSetId).toMatch(/^[a-z0-9.]+$/);
    }
  });

  it("every doc is manual, has exactly one primary, and valid entries", () => {
    for (const [docId, seed] of MANUAL_FUNCTION_SEED) {
      expect(seed.classifiedBy).toBe("manual");

      const primaries = seed.entries.filter((e) => e.primary);
      expect(primaries, `${docId} should have exactly one primary`).toHaveLength(1);

      for (const entry of seed.entries) {
        const decoded = Schema.decodeUnknownEither(CardFunctionEntrySchema)(entry);
        expect(decoded._tag, `${docId} entry should decode`).toBe("Right");
        expect(isSourceAllowedForVerb(entry.function, entry.source), `${docId} ${entry.function}/${entry.source}`).toBe(true);
      }
    }
  });

  it("classify returns a seeded manual doc without calling the LLM", async () => {
    const [docId, seed] = [...MANUAL_FUNCTION_SEED][0]!;
    const db = makeMockDb({
      [`card_functions/${docId}`]: {
        cardId: docId,
        classifiedAt: "2026-08-22T00:00:00Z",
        classifiedBy: "manual",
        entries: seed.entries,
        functions: [...new Set(seed.entries.map((e) => e.function))],
      },
    });
    let llmCalled = false;
    const vertex: VertexAiService = {
      ...NOOP_VERTEX,
      generateJson: () => {
        llmCalled = true;
        return Effect.succeed({ entries: [] });
      },
    };
    const classifier = makeCardFunctionClassifier(db, CARD_SEARCH_FAKE, vertex);

    const result = await Effect.runPromise(classifier.classify(docId));
    expect(llmCalled).toBe(false);
    expect(result).toEqual(seed.entries);
  });

  it("reclassify returns a seeded manual doc without calling the LLM", async () => {
    const [docId, seed] = [...MANUAL_FUNCTION_SEED][0]!;
    const db = makeMockDb({
      [`card_functions/${docId}`]: {
        cardId: docId,
        classifiedAt: "2026-08-22T00:00:00Z",
        classifiedBy: "manual",
        entries: seed.entries,
        functions: [...new Set(seed.entries.map((e) => e.function))],
      },
    });
    let llmCalled = false;
    const vertex: VertexAiService = {
      ...NOOP_VERTEX,
      generateJson: () => {
        llmCalled = true;
        return Effect.succeed({ entries: [] });
      },
    };
    const classifier = makeCardFunctionClassifier(db, CARD_SEARCH_FAKE, vertex);

    const result = await Effect.runPromise(classifier.reclassify(docId));
    expect(llmCalled).toBe(false);
    expect(result).toEqual(seed.entries);
  });
});
