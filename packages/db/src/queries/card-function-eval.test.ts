import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import type { VertexAiService } from "../llm/vertex.js";
import type { CardSearch, CardSearchResult } from "./card-search.js";

import { CARD_FUNCTION_EVAL_CASES, runCardFunctionEval } from "./card-function-eval.js";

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
  it("covers gust, pivot, snipe, spread, and draw", () => {
    const verbs = new Set(CARD_FUNCTION_EVAL_CASES.flatMap((c) => [...c.expected, ...(c.forbidden ?? [])]));
    expect(verbs.has("gust")).toBe(true);
    expect(verbs.has("pivot")).toBe(true);
    expect(verbs.has("snipe")).toBe(true);
    expect(verbs.has("spread")).toBe(true);
    expect(verbs.has("draw")).toBe(true);
  });

  it("has well-formed card ids", () => {
    for (const c of CARD_FUNCTION_EVAL_CASES) {
      expect(c.cardId).toMatch(/^[A-Z0-9]+-[A-Z0-9]+$/);
      expect(c.expected.length).toBeGreaterThan(0);
    }
  });
});

describe("runCardFunctionEval", () => {
  it("passes gust-only cases and fails others when the LLM always returns gust", async () => {
    const vertex = makeVertex([GUST_ENTRY]);
    const results = await Effect.runPromise(runCardFunctionEval(CARD_SEARCH_FAKE, vertex));

    const passed = results.filter((r) => r.passed).map((r) => r.cardId).sort();
    expect(passed).toEqual(["MEG-073", "MEG-114"].sort());

    const failed = results.filter((r) => !r.passed).map((r) => r.cardId);
    expect(failed).toContain("SFA-038"); // Fezandipiti ex: gust is forbidden
    expect(failed).toContain("MEG-130"); // Switch: needs pivot
    expect(failed).toContain("TEF-157"); // Prime Catcher: needs gust + pivot
  });

  it("never fails the whole eval on a per-case error", async () => {
    const noCard: CardSearch = {
      getByDocId: () => Effect.succeed(null),
      searchByToken: () => Effect.succeed([]),
      searchByTokens: () => Effect.succeed([]),
    };
    const vertex = makeVertex([GUST_ENTRY]);
    const results = await Effect.runPromise(runCardFunctionEval(noCard, vertex));
    expect(results.length).toBe(CARD_FUNCTION_EVAL_CASES.length);
    expect(results.every((r) => !r.passed)).toBe(true);
  });
});
