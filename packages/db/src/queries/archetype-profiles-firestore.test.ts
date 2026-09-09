/* eslint-disable @typescript-eslint/consistent-type-assertions -- Firestore SDK mock requires type assertion */
import { Effect } from "effect";
import { describe, expect, it, vi } from "vitest";

import { makeArchetypeProfileQueries } from "./archetype-profiles-firestore.js";

function buildMockDb(docs: Record<string, unknown>[]) {
  const mockDocs = docs.map((data, i) => ({ data: () => data, id: `doc-${String(i)}` }));
  const mockCollection = {
    get: vi.fn().mockResolvedValue({ docs: mockDocs }),
  };
  return { collection: vi.fn().mockReturnValue(mockCollection) } as unknown as FirebaseFirestore.Firestore;
}

const PROFILE = {
  archetype: "Charizard ex",
  coreCards: [{ avgCopies: 3, category: "pokemon", name: "Charizard ex", weightedInclusion: 0.9 }],
  formatWindow: "2026-standard",
  lastUpdated: "2026-08-01T00:00:00Z",
  signatureCards: ["Charizard ex"],
  totalWeightedLists: 100,
  variableCards: [{ avgCopies: 1, inclusion: 0.5, name: "Boss's Orders" }],
};

describe("ArchetypeProfileQueries (Firestore)", () => {
  it("lists every well-formed profile", async () => {
    const queries = makeArchetypeProfileQueries(buildMockDb([PROFILE]));
    const result = await Effect.runPromise(queries.listAll());
    expect(result).toEqual([{ ...PROFILE, parentArchetype: "", variantName: "" }]);
  });

  it("drops an undecodable profile instead of throwing", async () => {
    const queries = makeArchetypeProfileQueries(buildMockDb([PROFILE, { archetype: "Broken" }]));
    const result = await Effect.runPromise(queries.listAll());
    expect(result.map((p) => p.archetype)).toEqual(["Charizard ex"]);
  });
});
