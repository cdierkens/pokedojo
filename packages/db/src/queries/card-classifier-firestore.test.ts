/**
 * CardClassifier Firestore tests.
 *
 * Tests the cache-read logic using a mock Firestore.
 * LLM classification is behind a separate interface and not tested here.
 */
import type { AxisId, CardRoleEntry } from "@pokedojo/logic";

import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import type { LlmClassifier } from "./card-classifier-firestore.js";

import { makeCardClassifier } from "./card-classifier-firestore.js";

// ---------------------------------------------------------------------------
// Mock Firestore
// ---------------------------------------------------------------------------

function makeMockDb(docs: Record<string, Record<string, unknown>>) {
  return {
    collection: (name: string) => ({
      doc: (id: string) => ({
        get: async () => {
          const data = docs[`${name}/${id}`];
          return { data: () => data, exists: !!data };
        },
        set: async () => {},
      }),
    }),
  };
}

// ---------------------------------------------------------------------------
// Mock LLM
// ---------------------------------------------------------------------------

function makeMockLlm(responses: Record<string, { axis: AxisId; strength: number }[]>): LlmClassifier {
  return {
    classifyCards: (cardNames: readonly string[]) =>
      Effect.succeed(
        new Map<string, readonly CardRoleEntry[]>(
          cardNames.map((name) => [name, responses[name] ?? []]),
        ),
      ),
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("CardClassifier (Firestore)", () => {
  it("returns cached classifications for known cards", async () => {
    const db = makeMockDb({
      "card_roles/Boss's Orders": {
        classifiedAt: "2025-01-01",
        classifiedBy: "llm",
        roles: [{ axis: "gust-targeting", strength: 10 }],
      },
      "card_roles/Ultra Ball": {
        classifiedAt: "2025-01-01",
        classifiedBy: "llm",
        roles: [
          { axis: "draw-search", strength: 8 },
          { axis: "consistency-setup", strength: 6 },
        ],
      },
    });

    const llm = makeMockLlm({});
    const classifier = makeCardClassifier(
      db,
      llm,
    );

    const result = await Effect.runPromise(
      classifier.getCachedClassifications(["Ultra Ball", "Boss's Orders"]),
    );

    expect(result.classified.size).toBe(2);
    expect(result.unclassified).toHaveLength(0);

    const ultraBall = result.classified.get("Ultra Ball");
    expect(ultraBall).toHaveLength(2);
    expect(ultraBall?.[0]).toEqual({ axis: "draw-search", strength: 8 });
  });

  it("identifies unclassified cards from cache", async () => {
    const db = makeMockDb({
      "card_roles/Ultra Ball": {
        classifiedAt: "2025-01-01",
        classifiedBy: "llm",
        roles: [{ axis: "draw-search", strength: 8 }],
      },
      // "New Card" is NOT in the cache
    });

    const llm = makeMockLlm({});
    const classifier = makeCardClassifier(
      db,
      llm,
    );

    const result = await Effect.runPromise(
      classifier.getCachedClassifications(["Ultra Ball", "New Card"]),
    );

    expect(result.classified.size).toBe(1);
    expect(result.unclassified).toEqual(["New Card"]);
  });

  it("classifies unknown cards via LLM and returns full map", async () => {
    const db = makeMockDb({
      "card_roles/Ultra Ball": {
        classifiedAt: "2025-01-01",
        classifiedBy: "llm",
        roles: [{ axis: "draw-search", strength: 8 }],
      },
    });

    const llm = makeMockLlm({
      "New Card": [
        { axis: "disruption-control", strength: 7 },
      ],
    });

    const classifier = makeCardClassifier(
      db,
      llm,
    );

    const result = await Effect.runPromise(
      classifier.getClassifications(["Ultra Ball", "New Card"]),
    );

    expect(result.size).toBe(2);
    expect(result.get("Ultra Ball")).toHaveLength(1);
    expect(result.get("New Card")).toEqual([
      { axis: "disruption-control", strength: 7 },
    ]);
  });

  it("handles empty card list", async () => {
    const db = makeMockDb({});
    const llm = makeMockLlm({});
    const classifier = makeCardClassifier(
      db,
      llm,
    );

    const result = await Effect.runPromise(
      classifier.getClassifications([]),
    );

    expect(result.size).toBe(0);
  });

  it("deduplicates card names", async () => {
    const db = makeMockDb({
      "card_roles/Ultra Ball": {
        classifiedAt: "2025-01-01",
        classifiedBy: "llm",
        roles: [{ axis: "draw-search", strength: 8 }],
      },
    });

    const llm = makeMockLlm({});
    const classifier = makeCardClassifier(
      db,
      llm,
    );

    const result = await Effect.runPromise(
      classifier.getClassifications(["Ultra Ball", "Ultra Ball", "Ultra Ball"]),
    );

    expect(result.size).toBe(1);
  });
});
