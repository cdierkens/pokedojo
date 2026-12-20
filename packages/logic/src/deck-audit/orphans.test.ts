import { describe, expect, it } from "vitest";

import type { ParsedDecklist } from "../decklist/types.js";
import type { ArchetypeProfile } from "./types.js";

import { detectOrphans } from "./orphans.js";

type SectionType = "Energy" | "Pokémon" | "Trainer";

interface TestEntry {
  count: number;
  name: string;
  type: SectionType;
}

function makeDecklist(entries: TestEntry[]): ParsedDecklist {
  const sections = new Map<SectionType, { count: number; name: string; ref: { collectorNumber: string; setCode: string } }[]>();
  for (const e of entries) {
    const sec = sections.get(e.type) ?? [];
    sec.push({ count: e.count, name: e.name, ref: { collectorNumber: "1", setCode: "SVI" } });
    sections.set(e.type, sec);
  }
  const sectionList = [...sections.entries()].map(([type, secEntries]) => ({
    declaredCount: secEntries.reduce((s, e) => s + e.count, 0),
    entries: secEntries,
    type,
  }));
  return {
    computedTotal: sectionList.reduce((s, sc) => s + sc.declaredCount, 0),
    errors: [],
    sections: sectionList,
  };
}

describe("detectOrphans", () => {
  it("returns empty when all pokemon are in core", () => {
    const decklist = makeDecklist([
      { count: 4, name: "Dragapult ex", type: "Pokémon" },
      { count: 4, name: "Drakloak", type: "Pokémon" },
    ]);
    const profile: ArchetypeProfile = {
      archetype: "Dragapult",
      coreCards: [
        { avgCopies: 4, category: "pokemon", name: "Dragapult ex", weightedInclusion: 0.95 },
        { avgCopies: 4, category: "pokemon", name: "Drakloak", weightedInclusion: 0.92 },
      ],
      formatWindow: "",
      lastUpdated: "",
      parentArchetype: "Dragapult",
      signatureCards: [],
      totalWeightedLists: 100,
      variableCards: [],
      variantName: "Dragapult ex",
    };

    const result = detectOrphans(decklist, profile);
    expect(result).toHaveLength(0);
  });

  it("detects orphan pokemon not in core", () => {
    const decklist = makeDecklist([
      { count: 4, name: "Dragapult ex", type: "Pokémon" },
      { count: 1, name: "Mew ex", type: "Pokémon" },
    ]);
    const profile: ArchetypeProfile = {
      archetype: "Dragapult",
      coreCards: [
        { avgCopies: 4, category: "pokemon", name: "Dragapult ex", weightedInclusion: 0.95 },
      ],
      formatWindow: "",
      lastUpdated: "",
      parentArchetype: "Dragapult",
      signatureCards: [],
      totalWeightedLists: 100,
      variableCards: [],
      variantName: "Dragapult ex",
    };

    const result = detectOrphans(decklist, profile);
    expect(result).toHaveLength(1);
    expect(result[0].card).toBe("Mew ex");
    expect(result[0].issue).toContain("Dragapult ex");
  });

  it("flags low-inclusion pokemon as orphans (not core)", () => {
    const decklist = makeDecklist([
      { count: 4, name: "Dragapult ex", type: "Pokémon" },
      { count: 1, name: "Lumineon V", type: "Pokémon" },
    ]);
    const profile: ArchetypeProfile = {
      archetype: "Dragapult",
      coreCards: [
        { avgCopies: 4, category: "pokemon", name: "Dragapult ex", weightedInclusion: 0.95 },
        { avgCopies: 1, category: "pokemon", name: "Lumineon V", weightedInclusion: 0.4 },
      ],
      formatWindow: "",
      lastUpdated: "",
      parentArchetype: "Dragapult",
      signatureCards: [],
      totalWeightedLists: 100,
      variableCards: [],
      variantName: "Dragapult ex",
    };

    const result = detectOrphans(decklist, profile);
    expect(result).toHaveLength(1);
    expect(result[0].card).toBe("Lumineon V");
  });

  it("ignores trainer and energy cards", () => {
    const decklist = makeDecklist([
      { count: 4, name: "Dragapult ex", type: "Pokémon" },
      { count: 4, name: "Ultra Ball", type: "Trainer" },
      { count: 4, name: "Basic {P} Energy", type: "Energy" },
    ]);
    const profile: ArchetypeProfile = {
      archetype: "Dragapult",
      coreCards: [
        { avgCopies: 4, category: "pokemon", name: "Dragapult ex", weightedInclusion: 0.95 },
      ],
      formatWindow: "",
      lastUpdated: "",
      parentArchetype: "Dragapult",
      signatureCards: [],
      totalWeightedLists: 100,
      variableCards: [],
      variantName: "Dragapult ex",
    };

    const result = detectOrphans(decklist, profile);
    expect(result).toHaveLength(0);
  });
});
