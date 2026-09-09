/* eslint-disable @typescript-eslint/consistent-type-assertions -- Firestore SDK mock requires type assertion */
import { Effect } from "effect";
import { describe, expect, it, vi } from "vitest";

import { makeMatchupBaselineQueries } from "./matchup-baselines-firestore.js";

function buildMockDb(docs: Record<string, unknown>[]) {
  const mockDocs = docs.map((data, i) => ({ data: () => data, id: `doc-${String(i)}` }));
  const mockQuery = {
    get: vi.fn().mockResolvedValue({ docs: mockDocs }),
  };
  const mockCollection = {
    where: vi.fn().mockReturnValue(mockQuery),
  };
  return { collection: vi.fn().mockReturnValue(mockCollection) } as unknown as FirebaseFirestore.Firestore;
}

const BASELINE = {
  archetype: "Charizard ex",
  formatWindow: "2026-standard",
  lastUpdated: "2026-08-01T00:00:00Z",
  matchCount: 42,
  opponentArchetype: "Gardevoir ex",
  winPct: 0.55,
};

describe("MatchupBaselineQueries (Firestore)", () => {
  it("lists every well-formed baseline for an archetype", async () => {
    const queries = makeMatchupBaselineQueries(buildMockDb([BASELINE]));
    const result = await Effect.runPromise(queries.listForArchetype("Charizard ex"));
    expect(result).toEqual([BASELINE]);
  });

  it("drops an undecodable baseline instead of throwing", async () => {
    const queries = makeMatchupBaselineQueries(buildMockDb([BASELINE, { archetype: "Broken" }]));
    const result = await Effect.runPromise(queries.listForArchetype("Charizard ex"));
    expect(result.map((b) => b.opponentArchetype)).toEqual(["Gardevoir ex"]);
  });
});
