import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import type { VertexAiService } from "../llm/vertex.js";
import type { CardSearch, CardSearchResult } from "./card-search.js";

import { evalCase } from "./card-function-eval.js";

function makeCard(cardId: string): CardSearchResult {
  return {
    abilities: null,
    attacks: [{ damage: "10", effect: "During your opponent's next turn, they can't play any Item cards from their hand.", name: "Itchy Pollen" }],
    category: "Pokemon",
    dexId: null,
    docId: cardId,
    effect: null,
    energyType: null,
    evolveFrom: null,
    hp: 30,
    image: null,
    localId: null,
    name: "Budew",
    rarity: null,
    regulationMark: "H",
    resistances: null,
    retreat: 0,
    searchTokens: [],
    setId: null,
    setName: "Prismatic Evolutions",
    stage: "Basic",
    subtypes: null,
    suffix: null,
    trainerType: null,
    types: ["Grass"],
    weaknesses: null,
  };
}

const CARD_SEARCH_FAKE: CardSearch = {
  getByDocId: (id) => Effect.succeed(makeCard(id)),
  searchByToken: () => Effect.succeed([]),
  searchByTokens: () => Effect.succeed([]),
};

function vertexReturning(entries: unknown[]): VertexAiService {
  return {
    embedBatch: () => Effect.succeed([]),
    embedText: () => Effect.succeed([]),
    generateContent: () => Effect.succeed(""),
    generateJson: () => Effect.succeed({ entries }),
  };
}

describe("evalCase target pinning", () => {
  it("passes when an expected target is present on the matching entry", async () => {
    const result = await Effect.runPromise(
      evalCase(CARD_SEARCH_FAKE, vertexReturning([
        { confidence: 0.9, function: "lock", scope: null, source: "attack", strength: 0.9, target: "item" },
      ]), {
        cardId: "PRE-004",
        expected: ["lock"],
        expectedTargets: [{ function: "lock", target: "item" }],
      }),
    );
    expect(result.passed).toBe(true);
  });

  it("fails when the expected target is absent (different valid target)", async () => {
    const result = await Effect.runPromise(
      evalCase(CARD_SEARCH_FAKE, vertexReturning([
        { confidence: 0.9, function: "lock", scope: null, source: "attack", strength: 0.9, target: "attack" },
      ]), {
        cardId: "PRE-004",
        expected: ["lock"],
        expectedTargets: [{ function: "lock", target: "item" }],
      }),
    );
    expect(result.passed).toBe(false);
    expect(result.message).toContain("target");
  });

  it("fails when the target is null instead of the expected value", async () => {
    const result = await Effect.runPromise(
      evalCase(CARD_SEARCH_FAKE, vertexReturning([
        { confidence: 0.9, function: "lock", scope: null, source: "attack", strength: 0.9, target: null },
      ]), {
        cardId: "PRE-004",
        expected: ["lock"],
        expectedTargets: [{ function: "lock", target: "item" }],
      }),
    );
    expect(result.passed).toBe(false);
  });
});
