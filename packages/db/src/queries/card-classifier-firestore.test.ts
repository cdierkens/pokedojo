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
    classifyCards: (cardIds: readonly string[]) =>
      Effect.succeed(
        new Map<string, readonly CardRoleEntry[]>(
          cardIds.map((id) => [id, responses[id] ?? []]),
        ),
      ),
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("CardClassifier (Firestore)", () => {
  it("returns cached classifications for known card IDs", async () => {
    const db = makeMockDb({
      "card_roles/ASC-256": {
        classifiedAt: "2025-01-01",
        classifiedBy: "llm",
        roles: [{ axis: "gust-targeting", strength: 10 }],
      },
      "card_roles/ASC-264": {
        classifiedAt: "2025-01-01",
        classifiedBy: "llm",
        roles: [
          { axis: "draw-search", strength: 8 },
          { axis: "consistency-setup", strength: 6 },
        ],
      },
    });

    const llm = makeMockLlm({});
    const classifier = makeCardClassifier(db, llm);

    const result = await Effect.runPromise(
      classifier.getCachedClassifications(["ASC-264", "ASC-256"]),
    );

    expect(result.classified.size).toBe(2);
    expect(result.unclassified).toHaveLength(0);

    const ultraBall = result.classified.get("ASC-264");
    expect(ultraBall).toHaveLength(2);
    expect(ultraBall?.[0]).toEqual({ axis: "draw-search", strength: 8 });
  });

  it("identifies unclassified card IDs from cache", async () => {
    const db = makeMockDb({
      "card_roles/ASC-264": {
        classifiedAt: "2025-01-01",
        classifiedBy: "llm",
        roles: [{ axis: "draw-search", strength: 8 }],
      },
    });

    const llm = makeMockLlm({});
    const classifier = makeCardClassifier(db, llm);

    const result = await Effect.runPromise(
      classifier.getCachedClassifications(["ASC-264", "SCR-99"]),
    );

    expect(result.classified.size).toBe(1);
    expect(result.unclassified).toEqual(["SCR-99"]);
  });

  it("classifies unknown cards via LLM and returns full map", async () => {
    const db = makeMockDb({
      "card_roles/ASC-264": {
        classifiedAt: "2025-01-01",
        classifiedBy: "llm",
        roles: [{ axis: "draw-search", strength: 8 }],
      },
    });

    const llm = makeMockLlm({
      "SCR-99": [
        { axis: "disruption-control", strength: 7 },
      ],
    });

    const classifier = makeCardClassifier(db, llm);

    const result = await Effect.runPromise(
      classifier.getClassifications(["ASC-264", "SCR-99"]),
    );

    expect(result.size).toBe(2);
    expect(result.get("ASC-264")).toHaveLength(1);
    expect(result.get("SCR-99")).toEqual([
      { axis: "disruption-control", strength: 7 },
    ]);
  });

  it("handles empty card list", async () => {
    const db = makeMockDb({});
    const llm = makeMockLlm({});
    const classifier = makeCardClassifier(db, llm);

    const result = await Effect.runPromise(
      classifier.getClassifications([]),
    );

    expect(result.size).toBe(0);
  });

  it("deduplicates card IDs", async () => {
    const db = makeMockDb({
      "card_roles/ASC-264": {
        classifiedAt: "2025-01-01",
        classifiedBy: "llm",
        roles: [{ axis: "draw-search", strength: 8 }],
      },
    });

    const llm = makeMockLlm({});
    const classifier = makeCardClassifier(db, llm);

    const result = await Effect.runPromise(
      classifier.getClassifications(["ASC-264", "ASC-264", "ASC-264"]),
    );

    expect(result.size).toBe(1);
  });
});
