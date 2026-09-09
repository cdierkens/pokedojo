/* eslint-disable @typescript-eslint/consistent-type-assertions -- Firestore SDK mock requires type assertion */
import { Effect, Logger, LogLevel } from "effect";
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

/** Runs an Effect, capturing every log message emitted at WARN or above. */
async function runCapturingWarnings<A, E>(effect: Effect.Effect<A, E>): Promise<{ readonly logs: readonly string[]; readonly value: A }> {
  const logs: string[] = [];
  const captureLogger = Logger.make(({ logLevel, message }) => {
    if (logLevel._tag === "Warning" || logLevel._tag === "Error") {
      logs.push(String(message));
    }
  });
  const value = await Effect.runPromise(
    effect.pipe(
      Logger.withMinimumLogLevel(LogLevel.Warning),
      Effect.provide(Logger.replace(Logger.defaultLogger, captureLogger)),
    ),
  );
  return { logs, value };
}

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

  it("drops an undecodable document from a batch lookup, logging the getForCards operation", async () => {
    const queries = makeCardFunctionQueries(buildMockDb({
      "card_functions/SSP-076": {
        cardId: "SSP-076",
        classifiedAt: "2026-08-18T00:00:00Z",
        classifiedBy: "llm",
        entries: [ENTRY],
        functions: ["accel"],
      },
      "card_functions/SSP-BAD": {
        cardId: "SSP-BAD",
        entries: "not-an-array",
      },
    }));

    const { logs, value } = await runCapturingWarnings(
      queries.getForCards(["SSP-076", "SSP-BAD"]),
    );
    expect(value.size).toBe(1);
    expect(value.get("SSP-076")).toEqual([ENTRY]);
    expect(logs).toHaveLength(1);
    expect(logs[0]).toContain("SSP-BAD");
    expect(logs[0]).toContain("cardFunctions.getForCards");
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
