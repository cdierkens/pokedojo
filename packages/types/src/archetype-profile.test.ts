import { Schema } from "effect";
import { describe, expect, it } from "vitest";

import { ArchetypeProfileSchema } from "./archetype-profile.js";

const baseProfile = {
  archetype: "Charizard ex",
  coreCards: [{ avgCopies: 3, category: "pokemon", name: "Charizard ex", weightedInclusion: 0.9 }],
  formatWindow: "2026-standard",
  lastUpdated: "2026-08-01T00:00:00Z",
  parentArchetype: "Charizard",
  signatureCards: ["Charizard ex"],
  totalWeightedLists: 100,
  variableCards: [{ avgCopies: 1, inclusion: 0.5, name: "Boss's Orders" }],
  variantName: "Charizard ex",
};

describe("ArchetypeProfileSchema", () => {
  it("decodes old profiles without sample fields", () => {
    const decoded = Schema.decodeUnknownSync(ArchetypeProfileSchema)(baseProfile);

    expect(decoded.sampleSize).toBeUndefined();
    expect(decoded.tierBreakdown).toBeUndefined();
  });

  it("decodes profile sample fields", () => {
    const decoded = Schema.decodeUnknownSync(ArchetypeProfileSchema)({
      ...baseProfile,
      sampleSize: 31,
      tierBreakdown: { official: 10, online: 21 },
    });

    expect(decoded.sampleSize).toBe(31);
    expect(decoded.tierBreakdown).toEqual({ official: 10, online: 21 });
  });
});
