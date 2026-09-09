/* eslint-disable @typescript-eslint/consistent-type-assertions -- Firestore SDK mock requires type assertion */
import { Effect } from "effect";
import { describe, expect, it, vi } from "vitest";

import { makeCardFunctionQueries } from "./card-functions-firestore.js";

function buildMockDb(docs: Record<string, Record<string, unknown>>) {
  const mockCollection = (collectionName: string) => ({
    doc: (id: string) => ({
      get: vi.fn().mockResolvedValue({
        data: () => docs[`${collectionName}/${id}`],
        exists: `${collectionName}/${id}` in docs,
      }),
    }),
    get: vi.fn().mockResolvedValue({
      docs: Object.entries(docs)
        .filter(([k]) => k.startsWith(`${collectionName}/`))
        .map(([k, data]) => ({ data: () => data, id: k.slice(collectionName.length + 1) })),
    }),
    where: (_field: string, _op: string, value: string) => ({
      get: async () => ({
        docs: Object.entries(docs)
          .filter(([k]) => k.startsWith(`${collectionName}/`))
          .filter(([, data]) => {
            const arr = data.functions;
            return Array.isArray(arr) && arr.includes(value);
          })
          .map(([k, data]) => ({ data: () => data, id: k.slice(collectionName.length + 1) })),
      }),
    }),
  });
  return { collection: vi.fn().mockImplementation(mockCollection) } as unknown as FirebaseFirestore.Firestore;
}

const ENTRY = {
  confidence: 0.85,
  function: "accel",
  primary: true,
  scope: "generic",
  source: "supporter",
  strength: 0.9,
  target: "energy",
};

describe("CardFunctionQueries (Firestore)", () => {
  it("returns a classified card by id", async () => {
    const queries = makeCardFunctionQueries(buildMockDb({
      "card_functions/SSP-076": {
        cardId: "SSP-076",
        classifiedAt: "2026-08-18T00:00:00Z",
        classifiedBy: "llm",
        entries: [ENTRY],
        functions: ["accel"],
      },
    }));

    const result = await Effect.runPromise(queries.getForCard("SSP-076"));
    expect(result?.entries).toEqual([ENTRY]);
  });

  it("returns null for an unclassified card", async () => {
    const queries = makeCardFunctionQueries(buildMockDb({}));
    const result = await Effect.runPromise(queries.getForCard("SSP-999"));
    expect(result).toBeNull();
  });

  it("drops an undecodable card function document instead of throwing", async () => {
    const queries = makeCardFunctionQueries(buildMockDb({
      "card_functions/SSP-BAD": {
        cardId: "SSP-BAD",
        entries: "not-an-array",
      },
    }));
    const result = await Effect.runPromise(queries.getForCard("SSP-BAD"));
    expect(result).toBeNull();
  });

  it("returns entries for many cards, omitting missing", async () => {
    const queries = makeCardFunctionQueries(buildMockDb({
      "card_functions/SSP-076": {
        cardId: "SSP-076",
        classifiedAt: "2026-08-18T00:00:00Z",
        classifiedBy: "llm",
        entries: [ENTRY],
        functions: ["accel"],
      },
    }));

    const result = await Effect.runPromise(queries.getForCards(["SSP-076", "SSP-999"]));
    expect(result.size).toBe(1);
    expect(result.get("SSP-076")).toEqual([ENTRY]);
  });

  it("lists docs with low-confidence entries", async () => {
    const queries = makeCardFunctionQueries(buildMockDb({
      "card_functions/SSP-076": {
        cardId: "SSP-076",
        classifiedAt: "2026-08-18T00:00:00Z",
        classifiedBy: "llm",
        entries: [{ ...ENTRY, confidence: 0.4 }],
        functions: ["accel"],
      },
      "card_functions/SSP-077": {
        cardId: "SSP-077",
        classifiedAt: "2026-08-18T00:00:00Z",
        classifiedBy: "llm",
        entries: [{ ...ENTRY, confidence: 0.9 }],
        functions: ["accel"],
      },
    }));

    const result = await Effect.runPromise(queries.listLowConfidence(0.7));
    expect(result.map((d) => d.cardId)).toEqual(["SSP-076"]);
  });

  it("drops undecodable docs from the low-confidence listing instead of throwing", async () => {
    const queries = makeCardFunctionQueries(buildMockDb({
      "card_functions/SSP-076": {
        cardId: "SSP-076",
        classifiedAt: "2026-08-18T00:00:00Z",
        classifiedBy: "llm",
        entries: [{ ...ENTRY, confidence: 0.4 }],
        functions: ["accel"],
      },
      "card_functions/SSP-BAD": {
        cardId: "SSP-BAD",
        entries: "not-an-array",
      },
    }));

    const result = await Effect.runPromise(queries.listLowConfidence(0.7));
    expect(result.map((d) => d.cardId)).toEqual(["SSP-076"]);
  });

  it("reverse-looks-up cardIds by function", async () => {
    const queries = makeCardFunctionQueries(buildMockDb({
      "card_functions/SSP-076": {
        cardId: "SSP-076",
        classifiedAt: "2026-08-18T00:00:00Z",
        classifiedBy: "llm",
        entries: [ENTRY],
        functions: ["accel"],
      },
      "card_functions/SSP-077": {
        cardId: "SSP-077",
        classifiedAt: "2026-08-18T00:00:00Z",
        classifiedBy: "llm",
        entries: [{ ...ENTRY, function: "heal" }],
        functions: ["heal"],
      },
    }));

    const result = await Effect.runPromise(queries.findByFunction("accel"));
    expect(result).toEqual(["SSP-076"]);
  });
});
