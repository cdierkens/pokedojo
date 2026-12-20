import { describe, expect, it } from "vitest";

import type { ParsedDecklist } from "../decklist/types.js";
import type { ArchetypeProfile } from "./types.js";

import { matchArchetype } from "./matcher.js";

const makeProfile = (variantName: string, signatureCards: string[], coreCards: ArchetypeProfile["coreCards"] = []): ArchetypeProfile => ({
  archetype: variantName.split("/")[0]?.trim() ?? variantName,
  coreCards,
  formatWindow: "2025-04-01/2026-06-01",
  lastUpdated: "2026-06-10",
  parentArchetype: variantName.split("/")[0]?.trim() ?? variantName,
  signatureCards,
  totalWeightedLists: 100,
  variableCards: [],
  variantName,
});

const makeDecklist = (cardNames: string[]): ParsedDecklist => ({
  computedTotal: cardNames.length,
  errors: [],
  sections: [
    {
      declaredCount: cardNames.length,
      entries: cardNames.map((name) => ({
        count: 1,
        name,
        ref: { collectorNumber: "1", setCode: "SVI" },
      })),
      type: "Pokémon",
    },
  ],
});

describe("matchArchetype", () => {
  it("returns null when no profiles provided", () => {
    const deck = makeDecklist(["Charizard ex"]);
    expect(matchArchetype(deck, [])).toBeNull();
  });

  it("returns null when no profile signatures match", () => {
    const deck = makeDecklist(["Pikachu", "Raichu"]);
    const profiles = [makeProfile("Charizard ex", ["Charizard ex", "Arcanine"])];
    expect(matchArchetype(deck, profiles)).toBeNull();
  });

  it("returns exact match when one profile matches all signatures", () => {
    const deck = makeDecklist(["Dragapult ex", "Dusknoir", "Rare Candy"]);
    const profiles = [
      makeProfile("Dragapult ex / Dusknoir", ["Dragapult ex", "Dusknoir"]),
      makeProfile("Charizard ex", ["Charizard ex"]),
    ];
    const result = matchArchetype(deck, profiles);
    expect(result).not.toBeNull();
    expect(result?.profile.variantName).toBe("Dragapult ex / Dusknoir");
    expect(result?.matchScore).toBe(1);
  });

  it("picks profile with best core overlap when multiple match signatures", () => {
    const deck = makeDecklist(["Dragapult ex", "Dusknoir", "Rare Candy", "Ultra Ball"]);
    const profiles = [
      makeProfile("Dragapult ex", ["Dragapult ex"], [
        { avgCopies: 4, category: "pokemon", name: "Dragapult ex", weightedInclusion: 0.95 },
      ]),
      makeProfile("Dragapult ex / Dusknoir", ["Dragapult ex", "Dusknoir"], [
        { avgCopies: 4, category: "pokemon", name: "Dragapult ex", weightedInclusion: 0.95 },
        { avgCopies: 3, category: "pokemon", name: "Dusknoir", weightedInclusion: 0.85 },
      ]),
    ];
    const result = matchArchetype(deck, profiles);
    expect(result?.profile.variantName).toBe("Dragapult ex / Dusknoir");
    expect(result?.matchScore).toBeGreaterThan(0);
  });

  it("returns null for empty decklist", () => {
    const deck: ParsedDecklist = { computedTotal: 0, errors: [], sections: [] };
    const profiles = [makeProfile("Charizard ex", ["Charizard ex"])];
    expect(matchArchetype(deck, profiles)).toBeNull();
  });
});
