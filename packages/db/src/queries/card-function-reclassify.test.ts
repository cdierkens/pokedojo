import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import type { CardFunctionClassifier } from "./card-function-classifier.js";

import { MANUAL_FUNCTION_SEED } from "../seed/card-functions-manual.js";
import { CardFunctionClassifyError } from "./card-function-classifier.js";
import { reclassifyStandardPool, type ReclassifyStore } from "./card-function-reclassify.js";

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

function makeStore(cardIds: readonly string[], initialCursor: null | string = null) {
  const state: { cursor: null | string; cursorsWritten: string[]; seedUpserts: string[] } = {
    cursor: initialCursor,
    cursorsWritten: [],
    seedUpserts: [],
  };
  const store: ReclassifyStore = {
    listStandardCardIds: () => Effect.succeed(cardIds),
    readCursor: () => Effect.succeed(state.cursor),
    upsertSeed: (docId) => {
      state.seedUpserts.push(docId);
      return Effect.succeed(undefined);
    },
    writeCursor: (docId) => {
      state.cursorsWritten.push(docId);
      state.cursor = docId;
      return Effect.succeed(undefined);
    },
  };
  return { state, store };
}

describe("reclassifyStandardPool", () => {
  it("upserts the manual seed and reclassifies every Standard card", async () => {
    const cardIds = ["SSP-076", "TWM-130"];
    const { state, store } = makeStore(cardIds);
    const reclassified: string[] = [];

    const result = await Effect.runPromise(reclassifyStandardPool(store, makeClassifier(reclassified)));

    expect(result.processed).toBe(2);
    expect(result.failed).toEqual([]);
    expect(reclassified).toEqual(["SSP-076", "TWM-130"]);
    for (const docId of MANUAL_FUNCTION_SEED.keys()) {
      expect(state.seedUpserts).toContain(docId);
    }
  });

  it("persists the cursor after each batch", async () => {
    const { state, store } = makeStore(["A-001", "B-002", "C-003", "D-004"]);

    const result = await Effect.runPromise(reclassifyStandardPool(store, makeClassifier([]), { concurrency: 2 }));

    expect(result.processed).toBe(4);
    expect(state.cursorsWritten).toEqual(["B-002", "D-004"]);
  });

  it("resumes from the persisted cursor when resume is true", async () => {
    const { store } = makeStore(["A-001", "B-002", "C-003"], "B-002");
    const reclassified: string[] = [];

    const result = await Effect.runPromise(reclassifyStandardPool(store, makeClassifier(reclassified), { resume: true }));

    expect(reclassified).toEqual(["C-003"]);
    expect(result.processed).toBe(1);
  });

  it("starts fresh by default even when a cursor is persisted", async () => {
    const { store } = makeStore(["A-001", "B-002", "C-003"], "B-002");
    const reclassified: string[] = [];

    const result = await Effect.runPromise(reclassifyStandardPool(store, makeClassifier(reclassified)));

    expect(reclassified).toEqual(["A-001", "B-002", "C-003"]);
    expect(result.processed).toBe(3);
  });

  it("honors the limit option and stops after N cards", async () => {
    const { state, store } = makeStore(["A-001", "B-002", "C-003", "D-004"]);

    const result = await Effect.runPromise(reclassifyStandardPool(store, makeClassifier([]), { limit: 2 }));

    expect(result.processed).toBe(2);
    expect(state.cursorsWritten).toEqual(["B-002"]);
  });

  it("continues past per-card failures and reports the failed ids", async () => {
    const classifier: CardFunctionClassifier = {
      classify: () => Effect.succeed([]),
      classifyMany: () => Effect.succeed(new Map()),
      reclassify: (id) => (id === "B-002" ? Effect.fail(new CardFunctionClassifyError({ message: "boom" })) : Effect.succeed([])),
    };
    const { store } = makeStore(["A-001", "B-002", "C-003"]);

    const result = await Effect.runPromise(reclassifyStandardPool(store, classifier));

    expect(result.processed).toBe(3);
    expect(result.failed).toEqual(["B-002"]);
  });
});
