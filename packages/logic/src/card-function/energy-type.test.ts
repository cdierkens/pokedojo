import { describe, expect, it } from "vitest";

import { extractExplicitAttackEnergy, normalizeEnergyType, renderTypeVocabularyPrompt, stripAttackEnergyWords } from "./energy-type.js";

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

describe("extractExplicitAttackEnergy", () => {
  it('detects the "X energy attack" phrase', () => {
    expect(extractExplicitAttackEnergy("water energy attack")).toBe("water");
    expect(extractExplicitAttackEnergy("electric energy attack")).toBe("lightning");
  });

  it('detects "attack … X energy" phrasing', () => {
    expect(extractExplicitAttackEnergy("attack that costs lightning energy")).toBe("lightning");
  });

  it("does not treat a bare type word or a bare energy mention as an attack cost", () => {
    expect(extractExplicitAttackEnergy("dark pokemon with draw")).toBeUndefined();
    expect(extractExplicitAttackEnergy("accelerate water energy")).toBeUndefined();
    expect(extractExplicitAttackEnergy("Dark Patch")).toBeUndefined();
  });
});

describe("stripAttackEnergyWords", () => {
  it("removes the attack-energy phrase from free text", () => {
    expect(stripAttackEnergyWords("water energy attack with retreat lock")).toBe("with retreat lock");
  });

  it("leaves text untouched when no attack-energy phrase is present", () => {
    expect(stripAttackEnergyWords("dark pokemon with draw")).toBe("dark pokemon with draw");
  });
});

describe("renderTypeVocabularyPrompt", () => {
  it("lists canonical names and their colloquial aliases", () => {
    const prompt = renderTypeVocabularyPrompt();
    expect(prompt).toContain("darkness");
    expect(prompt).toContain("dark");
    expect(prompt).toContain("lightning");
    expect(prompt).toContain("electric");
  });
});
