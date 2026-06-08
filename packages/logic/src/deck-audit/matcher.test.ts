import { describe, expect, it } from "vitest";

import type { ParsedDecklist } from "../decklist/types.js";
import type { ArchetypeProfile } from "./types.js";

import { matchArchetype } from "./matcher.js";

const makeProfile = (archetype: string, signatureCards: string[]): ArchetypeProfile => ({
  archetype,
  clusters: [],
  coreCards: [],
  formatWindow: "2025-04-01/2026-06-01",
  lastUpdated: "2026-06-10",
  signatureCards,
  totalWeightedLists: 100,
  variableCards: [],
});

const makeDecklist = (cardNames: string[]): ParsedDecklist => ({
  computedTotal: cardNames.length,
  sections: [
    {
      declaredCount: cardNames.length,
      entries: cardNames.map((name) => ({
        count: 1,
        name,
        ref: { collectorNumber: 1, setCode: "SVI" },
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
    expect(result?.archetype).toBe("Dragapult ex / Dusknoir");
    expect(result?.confidence).toBe("exact");
  });

  it("picks more specific profile when multiple match", () => {
    const deck = makeDecklist(["Dragapult ex", "Dusknoir", "Rare Candy"]);
    const profiles = [
      makeProfile("Dragapult ex", ["Dragapult ex"]),
      makeProfile("Dragapult ex / Dusknoir", ["Dragapult ex", "Dusknoir"]),
    ];
    const result = matchArchetype(deck, profiles);
    expect(result?.archetype).toBe("Dragapult ex / Dusknoir");
    expect(result?.confidence).toBe("partial");
  });

  it("returns null for empty decklist", () => {
    const deck: ParsedDecklist = { computedTotal: 0, sections: [] };
    const profiles = [makeProfile("Charizard ex", ["Charizard ex"])];
    expect(matchArchetype(deck, profiles)).toBeNull();
  });
});
