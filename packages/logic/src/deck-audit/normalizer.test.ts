import { describe, expect, it } from "vitest";

import { buildNormalizedCardMap, normalizeEnergyName } from "./normalizer.js";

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
