import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import type { CardFunctionClassifier } from "./card-function-classifier.js";

import { MANUAL_FUNCTION_SEED } from "../seed/card-functions-manual.js";
import { CardFunctionClassifyError } from "./card-function-classifier.js";
import { reclassifyPool, type ReclassifyStore } from "./card-function-reclassify.js";

function makeClassifier(reclassified: string[]): CardFunctionClassifier {
  return {
    classify: () => Effect.succeed([]),
    classifyMany: () => Effect.succeed(new Map()),
    reclassify: (id) => {
      reclassified.push(id);
      return Effect.succeed([]);
    },
  };
}

function makeStore(cardIds: readonly string[], emptyCardIds: readonly string[] = []) {
  const state: { rulesetsRequested: string[]; seedUpserts: string[] } = { rulesetsRequested: [], seedUpserts: [] };
  const store: ReclassifyStore = {
    listEmptyLegalCardIds: (ruleset) => {
      state.rulesetsRequested.push(`empty:${ruleset}`);
      return Effect.succeed(emptyCardIds);
    },
    listLegalCardIds: (ruleset) => {
      state.rulesetsRequested.push(ruleset);
      return Effect.succeed(cardIds);
    },
    upsertSeed: (docId) => {
      state.seedUpserts.push(docId);
      return Effect.succeed(undefined);
    },
  };
  return { state, store };
}

describe("reclassifyPool", () => {
  it("upserts the manual seed and reclassifies every legal card in the ruleset", async () => {
    const { state, store } = makeStore(["SSP-076", "TWM-130"]);
    const reclassified: string[] = [];

    const result = await Effect.runPromise(reclassifyPool("standard", store, makeClassifier(reclassified)));

    expect(result.processed).toBe(2);
    expect(result.failed).toEqual([]);
    expect(reclassified).toEqual(["SSP-076", "TWM-130"]);
    expect(state.rulesetsRequested).toEqual(["standard"]);
    for (const docId of MANUAL_FUNCTION_SEED.keys()) {
      expect(state.seedUpserts).toContain(docId);
    }
  });

  it("honors the limit option and stops after N cards", async () => {
    const { store } = makeStore(["A-001", "B-002", "C-003", "D-004"]);
    const reclassified: string[] = [];

    const result = await Effect.runPromise(reclassifyPool("standard", store, makeClassifier(reclassified), { limit: 2 }));

    expect(result.processed).toBe(2);
    expect(reclassified).toEqual(["A-001", "B-002"]);
  });

  it("only reclassifies legal cards with empty function entries when requested", async () => {
    const { state, store } = makeStore(["A-001", "B-002", "C-003"], ["B-002", "C-003"]);
    const reclassified: string[] = [];

    const result = await Effect.runPromise(
      reclassifyPool("standard", store, makeClassifier(reclassified), { onlyEmpty: true }),
    );

    expect(result.processed).toBe(2);
    expect(reclassified).toEqual(["B-002", "C-003"]);
    expect(state.rulesetsRequested).toEqual(["empty:standard"]);
  });

  it("continues past per-card failures and reports the failed ids", async () => {
    const classifier: CardFunctionClassifier = {
      classify: () => Effect.succeed([]),
      classifyMany: () => Effect.succeed(new Map()),
      reclassify: (id) => (id === "B-002" ? Effect.fail(new CardFunctionClassifyError({ message: "boom" })) : Effect.succeed([])),
    };
    const { store } = makeStore(["A-001", "B-002", "C-003"]);

    const result = await Effect.runPromise(reclassifyPool("standard", store, classifier));

    expect(result.processed).toBe(3);
    expect(result.failed).toEqual(["B-002"]);
  });

  it("fails with RulesetNotPopulatedError for an unpopulated ruleset", async () => {
    const { store } = makeStore(["A-001"]);

    const result = await Effect.runPromise(reclassifyPool("glc", store, makeClassifier([])).pipe(Effect.either));

    expect(result._tag).toBe("Left");
    if (result._tag === "Left") expect(result.left._tag).toBe("RulesetNotPopulatedError");
  });
});
