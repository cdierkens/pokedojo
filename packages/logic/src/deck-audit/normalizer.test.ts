import { describe, expect, it } from "vitest";

import { buildCardIdMap, buildNormalizedCardMap, cardId, normalizeEnergyName, rekeyRoleMap } from "./normalizer.js";

describe("normalizeEnergyName", () => {
  it("converts TCG Live format to canonical", () => {
    expect(normalizeEnergyName("Basic {P} Energy")).toBe("Psychic Energy");
    expect(normalizeEnergyName("Basic {R} Energy")).toBe("Fire Energy");
    expect(normalizeEnergyName("Basic {D} Energy")).toBe("Darkness Energy");
    expect(normalizeEnergyName("Basic {G} Energy")).toBe("Grass Energy");
    expect(normalizeEnergyName("Basic {W} Energy")).toBe("Water Energy");
    expect(normalizeEnergyName("Basic {L} Energy")).toBe("Lightning Energy");
    expect(normalizeEnergyName("Basic {F} Energy")).toBe("Fighting Energy");
    expect(normalizeEnergyName("Basic {M} Energy")).toBe("Metal Energy");
    expect(normalizeEnergyName("Basic {N} Energy")).toBe("Dragon Energy");
    expect(normalizeEnergyName("Basic {C} Energy")).toBe("Colorless Energy");
  });

  it("passes through already-canonical names", () => {
    expect(normalizeEnergyName("Psychic Energy")).toBe("Psychic Energy");
    expect(normalizeEnergyName("Fire Energy")).toBe("Fire Energy");
  });

  it("handles variant formats with type name in them", () => {
    expect(normalizeEnergyName("Fire Energy - Basic")).toBe("Fire Energy");
    expect(normalizeEnergyName("Basic Fire Energy")).toBe("Fire Energy");
  });

  it("returns non-energy names unchanged", () => {
    expect(normalizeEnergyName("Ultra Ball")).toBe("Ultra Ball");
    expect(normalizeEnergyName("Dragapult ex")).toBe("Dragapult ex");
  });
});

describe("cardId", () => {
  it("returns set-number for non-energy cards", () => {
    expect(cardId("Ultra Ball", "ASC", "264")).toBe("ASC-264");
    expect(cardId("Dragapult ex", "TWM", "130")).toBe("TWM-130");
    expect(cardId("Dipplin", "SCR", "13")).toBe("SCR-13");
    expect(cardId("Dipplin", "TWM", "18")).toBe("TWM-18");
  });

  it("returns synthetic energy ID for TCG Live energy format", () => {
    expect(cardId("Basic {P} Energy", "MEE", "5")).toBe("energy-psychic");
    expect(cardId("Basic {R} Energy", "MEE", "2")).toBe("energy-fire");
    expect(cardId("Basic {D} Energy", "MEE", "7")).toBe("energy-darkness");
  });

  it("returns synthetic energy ID for canonical energy names", () => {
    expect(cardId("Psychic Energy", "SVE", "5")).toBe("energy-psychic");
    expect(cardId("Grass Energy", "MEE", "1")).toBe("energy-grass");
  });

  it("differentiates same-name cards from different sets", () => {
    const dipplinSCR = cardId("Dipplin", "SCR", "13");
    const dipplinTWM = cardId("Dipplin", "TWM", "18");
    expect(dipplinSCR).not.toBe(dipplinTWM);
  });
});

describe("buildCardIdMap", () => {
  it("builds card counts keyed by card ID", () => {
    const sections = [
      {
        declaredCount: 4,
        entries: [
          { count: 2, name: "Dipplin", ref: { collectorNumber: "13", setCode: "SCR" } },
          { count: 1, name: "Dipplin", ref: { collectorNumber: "18", setCode: "TWM" } },
        ],
        type: "Pokémon" as const,
      },
      {
        declaredCount: 4,
        entries: [
          { count: 4, name: "Ultra Ball", ref: { collectorNumber: "264", setCode: "ASC" } },
        ],
        type: "Trainer" as const,
      },
    ];

    const { cardCounts, cardNames } = buildCardIdMap(sections);
    expect(cardCounts.get("SCR-13")).toBe(2);
    expect(cardCounts.get("TWM-18")).toBe(1);
    expect(cardCounts.get("ASC-264")).toBe(4);
    expect(cardNames.get("SCR-13")).toBe("Dipplin");
    expect(cardNames.get("TWM-18")).toBe("Dipplin");
    expect(cardNames.get("ASC-264")).toBe("Ultra Ball");
  });

  it("uses synthetic IDs for energy and normalizes display names", () => {
    const sections = [
      {
        declaredCount: 7,
        entries: [
          { count: 4, name: "Basic {P} Energy", ref: { collectorNumber: "5", setCode: "MEE" } },
          { count: 3, name: "Basic {R} Energy", ref: { collectorNumber: "2", setCode: "MEE" } },
        ],
        type: "Energy" as const,
      },
    ];

    const { cardCounts, cardNames } = buildCardIdMap(sections);
    expect(cardCounts.get("energy-psychic")).toBe(4);
    expect(cardCounts.get("energy-fire")).toBe(3);
    expect(cardNames.get("energy-psychic")).toBe("Psychic Energy");
    expect(cardNames.get("energy-fire")).toBe("Fire Energy");
    // Should NOT have set-based keys for energy
    expect(cardCounts.has("MEE-5")).toBe(false);
  });

  it("sums copies of same card across duplicate entries", () => {
    const sections = [
      {
        declaredCount: 3,
        entries: [
          { count: 1, name: "Crispin", ref: { collectorNumber: "105", setCode: "PRE" } },
          { count: 1, name: "Crispin", ref: { collectorNumber: "105", setCode: "PRE" } },
          { count: 1, name: "Crispin", ref: { collectorNumber: "133", setCode: "SCR" } },
        ],
        type: "Trainer" as const,
      },
    ];

    const { cardCounts } = buildCardIdMap(sections);
    // Same set+number = same card, summed
    expect(cardCounts.get("PRE-105")).toBe(2);
    // Different printing = different card ID
    expect(cardCounts.get("SCR-133")).toBe(1);
  });
});

describe("buildNormalizedCardMap", () => {
  it("builds a map with normalized energy names and summed counts", () => {
    const sections = [
      {
        entries: [
          { count: 4, name: "Dreepy" },
          { count: 4, name: "Drakloak" },
        ],
      },
      {
        entries: [
          { count: 3, name: "Basic {P} Energy" },
          { count: 3, name: "Basic {R} Energy" },
        ],
      },
    ];

    const map = buildNormalizedCardMap(sections);
    expect(map.get("Dreepy")).toBe(4);
    expect(map.get("Psychic Energy")).toBe(3);
    expect(map.get("Fire Energy")).toBe(3);
    expect(map.has("Basic {P} Energy")).toBe(false);
  });

  it("sums duplicate entries across sections", () => {
    const sections = [
      { entries: [{ count: 2, name: "Ultra Ball" }] },
      { entries: [{ count: 2, name: "Ultra Ball" }] },
    ];

    const map = buildNormalizedCardMap(sections);
    expect(map.get("Ultra Ball")).toBe(4);
  });
});

describe("buildCardIdMap cardRefs", () => {
  it("maps every non-energy audit id back to its Live ref", () => {
    const { cardRefs } = buildCardIdMap([
      {
        entries: [
          { count: 2, name: "Dragapult ex", ref: { collectorNumber: "130", setCode: "TWM" } },
          { count: 4, name: "Basic {P} Energy", ref: { collectorNumber: "5", setCode: "SVE" } },
        ],
      },
    ]);
    expect(cardRefs.get("TWM-130")).toEqual({ collectorNumber: "130", setCode: "TWM" });
    expect(cardRefs.has("energy-psychic")).toBe(false);
  });
});

describe("rekeyRoleMap", () => {
  it("re-keys canonical doc-id classifications back to audit ids and reports misses", () => {
    const byDocId = new Map([["sv06-130", [{ axis: "draw-search", strength: 2 }]]]);
    const auditToDoc = new Map([["TWM-18", "sv06-018"], ["TWM-130", "sv06-130"]]);
    const { classified, unclassified } = rekeyRoleMap(byDocId, auditToDoc, ["energy-psychic"]);
    expect(classified.get("TWM-130")).toEqual([{ axis: "draw-search", strength: 2 }]);
    expect(unclassified).toEqual(["TWM-18", "energy-psychic"]);
  });
});
