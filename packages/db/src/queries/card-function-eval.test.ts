import { splitCardDocId } from "@pokedojo/logic";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import type { VertexAiService } from "../llm/vertex.js";
import type { CardSearch, CardSearchResult } from "./card-search.js";

import { CARD_FUNCTION_EVAL_CASES, evalCase, runCardFunctionEval } from "./card-function-eval.js";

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
    liveCode: null,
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
  getByRef: () => Effect.succeed(null),
  getByRefs: () => Effect.succeed([]),
  listBasicEnergy: () => Effect.succeed([]),
  listStandard: () => Effect.succeed([]),
  searchByToken: () => Effect.succeed([]),
  searchByTokens: () => Effect.succeed([]),
};

function makeVertex(entries: unknown[]): VertexAiService {
  return {
    embedBatch: () => Effect.succeed([]),
    embedText: () => Effect.succeed([]),
    generateContent: () => Effect.succeed(""),
    generateJson: () => Effect.succeed({ entries }),
  };
}

const GUST_ENTRY = { confidence: 1, function: "gust", scope: "bench-to-active", source: "supporter", strength: 0.95, target: "opponent-pokemon" };

describe("CARD_FUNCTION_EVAL_CASES", () => {
  it("covers gust, pivot, snipe, spread, lock, and draw", () => {
    const verbs = new Set(CARD_FUNCTION_EVAL_CASES.flatMap((c) => [...c.expected, ...(c.forbidden ?? [])]));
    expect(verbs.has("gust")).toBe(true);
    expect(verbs.has("pivot")).toBe(true);
    expect(verbs.has("snipe")).toBe(true);
    expect(verbs.has("spread")).toBe(true);
    expect(verbs.has("lock")).toBe(true);
    expect(verbs.has("draw")).toBe(true);
  });

  it("uses canonical tcgdex doc ids, never Live-code keys", () => {
    for (const c of CARD_FUNCTION_EVAL_CASES) {
      expect(splitCardDocId(c.cardId)?.tcgdexSetId).toMatch(/^[a-z][a-z0-9.-]*$/);
      expect(c.cardId).not.toMatch(/^[A-Z]{2,5}-\d{3}$/);
      expect(c.expected.length).toBeGreaterThan(0);
    }
  });
});

describe("runCardFunctionEval", () => {
  it("passes gust-only cases and fails others when the LLM always returns gust", async () => {
    const vertex = makeVertex([GUST_ENTRY]);
    const results = await Effect.runPromise(runCardFunctionEval(CARD_SEARCH_FAKE, vertex));

    const passed = results.filter((r) => r.passed).map((r) => r.cardId).sort();
    expect(passed).toEqual(["me01-073", "me01-114"].sort());

    const failed = results.filter((r) => !r.passed).map((r) => r.cardId);
    expect(failed).toContain("sv06.5-038"); // Fezandipiti ex: gust is forbidden
    expect(failed).toContain("me01-130"); // Switch: needs pivot
    expect(failed).toContain("sv05-157"); // Prime Catcher: needs gust + pivot
  });

  it("never fails the whole eval on a per-case error", async () => {
    const noCard: CardSearch = {
      getByDocId: () => Effect.succeed(null),
      getByRef: () => Effect.succeed(null),
      getByRefs: () => Effect.succeed([]),
      listBasicEnergy: () => Effect.succeed([]),
  listStandard: () => Effect.succeed([]),
      searchByToken: () => Effect.succeed([]),
      searchByTokens: () => Effect.succeed([]),
    };
    const vertex = makeVertex([GUST_ENTRY]);
    const results = await Effect.runPromise(runCardFunctionEval(noCard, vertex));
    expect(results.length).toBe(CARD_FUNCTION_EVAL_CASES.length);
    expect(results.every((r) => !r.passed)).toBe(true);
  });
});

describe("evalCase target pinning", () => {
  it("passes when an expected target is present on the matching entry", async () => {
    const result = await Effect.runPromise(
      evalCase(CARD_SEARCH_FAKE, makeVertex([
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
      evalCase(CARD_SEARCH_FAKE, makeVertex([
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
      evalCase(CARD_SEARCH_FAKE, makeVertex([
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
