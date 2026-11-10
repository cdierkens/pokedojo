/* eslint-disable @typescript-eslint/consistent-type-assertions -- Firestore SDK mock requires type assertion */
import { Effect, Either } from "effect";
import { describe, expect, it, vi } from "vitest";

import { makeSetCatalogQueries } from "./set-catalog-firestore.js";

function buildMockDb(docs: Record<string, unknown>[]) {
  const mockDocs = docs.map((data, i) => ({ data: () => data, id: `doc-${String(i)}` }));
  const mockCollection = {
    get: vi.fn().mockResolvedValue({ docs: mockDocs }),
  };
  return { collection: vi.fn().mockReturnValue(mockCollection) } as unknown as FirebaseFirestore.Firestore;
}

const SSP = {
  cardCount: 252,
  era: "sv",
  liveCode: "SSP",
  name: "Surging Sparks",
  paddingWidth: 3,
  releaseDate: "2024-11-08",
  tcgdexId: "sv08",
};

describe("SetCatalogQueries (Firestore)", () => {
  it("lists every set with all catalog fields, including its document id", async () => {
    const result = await Effect.runPromise(makeSetCatalogQueries(buildMockDb([SSP])).listAll());
    expect(result).toEqual([{ ...SSP, id: "doc-0" }]);
  });

  it("keeps a null releaseDate", async () => {
    const result = await Effect.runPromise(
      makeSetCatalogQueries(buildMockDb([{ ...SSP, releaseDate: null }])).listAll(),
    );
    expect(result[0]?.releaseDate).toBeNull();
  });

  it("fails on a malformed set instead of dropping it", async () => {
    const result = await Effect.runPromise(
      Effect.either(makeSetCatalogQueries(buildMockDb([SSP, { liveCode: "BROKEN" }])).listAll()),
    );
    expect(Either.isLeft(result)).toBe(true);
    if (Either.isLeft(result)) expect(result.left._tag).toBe("FirestoreDecodeError");
  });
});
