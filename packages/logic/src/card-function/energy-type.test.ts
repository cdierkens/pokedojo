import { describe, expect, it } from "vitest";

import { normalizeEnergyType } from "./energy-type.js";

describe("normalizeEnergyType", () => {
  it("maps colloquial alternates of the same TCG type to the canonical name", () => {
    expect(normalizeEnergyType("dark")).toBe("darkness");
    expect(normalizeEnergyType("electric")).toBe("lightning");
    expect(normalizeEnergyType("lightning")).toBe("lightning");
    expect(normalizeEnergyType("steel")).toBe("metal");
    expect(normalizeEnergyType("leaf")).toBe("grass");
    expect(normalizeEnergyType("plant")).toBe("grass");
    expect(normalizeEnergyType("normal")).toBe("colorless");
    expect(normalizeEnergyType("colourless")).toBe("colorless");
  });

  it("is case-insensitive and trims whitespace", () => {
    expect(normalizeEnergyType("Darkness")).toBe("darkness");
    expect(normalizeEnergyType("  Water ")).toBe("water");
  });

  it("returns the canonical name for every canonical type (identity)", () => {
    const canonicals = ["grass", "fire", "water", "lightning", "psychic", "fighting", "darkness", "metal", "fairy", "dragon", "colorless"];
    for (const c of canonicals) expect(normalizeEnergyType(c)).toBe(c);
  });

  it("returns undefined for game-type words and unknown values", () => {
    expect(normalizeEnergyType("ice")).toBeUndefined();
    expect(normalizeEnergyType("rock")).toBeUndefined();
    expect(normalizeEnergyType("ghost")).toBeUndefined();
    expect(normalizeEnergyType("")).toBeUndefined();
    expect(normalizeEnergyType(null)).toBeUndefined();
    expect(normalizeEnergyType(undefined)).toBeUndefined();
  });
});
