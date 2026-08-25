import { describe, expect, it } from "vitest";

import { extractExplicitAttackEnergy, extractExplicitType, normalizeEnergyType, renderTypeVocabularyPrompt, stripAttackEnergyWords } from "./energy-type.js";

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

  it("does not normalize a multi-word phrase (name-only contract)", () => {
    expect(normalizeEnergyType("water energy")).toBeUndefined();
    expect(normalizeEnergyType("darkness energy")).toBeUndefined();
  });
});

describe("extractExplicitAttackEnergy", () => {
  it('detects the "X energy attack" phrase', () => {
    expect(extractExplicitAttackEnergy("water energy attack")).toBe("water");
    expect(extractExplicitAttackEnergy("electric energy attack")).toBe("lightning");
    expect(extractExplicitAttackEnergy("darkness energy attack")).toBe("darkness");
  });

  it('detects "attack … X energy" phrasing', () => {
    expect(extractExplicitAttackEnergy("attack that costs lightning energy")).toBe("lightning");
    expect(extractExplicitAttackEnergy("attack with water energy")).toBe("water");
  });

  it("does not treat a bare type word or a bare energy mention as an attack cost", () => {
    expect(extractExplicitAttackEnergy("dark pokemon with draw")).toBeUndefined();
    expect(extractExplicitAttackEnergy("accelerate water energy")).toBeUndefined();
    expect(extractExplicitAttackEnergy("Dark Patch")).toBeUndefined();
  });

  it("does not map a Pokémon game type onto a TCG energy type", () => {
    expect(extractExplicitAttackEnergy("ice energy attack")).toBeUndefined();
    expect(extractExplicitAttackEnergy("rock energy attack")).toBeUndefined();
  });

  it("does not treat an intervening energy-action verb as an attack cost", () => {
    expect(extractExplicitAttackEnergy("attack then accelerate water energy")).toBeUndefined();
    expect(extractExplicitAttackEnergy("attack X then water energy")).toBeUndefined();
  });
});

describe("extractExplicitType", () => {
  it('detects an explicitly-asserted "X pokemon" / "X-type" type', () => {
    expect(extractExplicitType("dark pokemon with draw")).toBe("darkness");
    expect(extractExplicitType("water-type pokemon")).toBe("water");
    expect(extractExplicitType("lightning type")).toBe("lightning");
  });

  it("does not treat an attack energy mention as a Pokémon type", () => {
    expect(extractExplicitType("water energy attack")).toBeUndefined();
    expect(extractExplicitType("accelerate water energy")).toBeUndefined();
    expect(extractExplicitType("Dark Patch")).toBeUndefined();
  });

  it("detects a Pokémon type alongside an attack energy cost", () => {
    expect(extractExplicitType("water pokemon with water energy attack")).toBe("water");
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
