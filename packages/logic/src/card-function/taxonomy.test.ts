import { CARD_FUNCTION_VERBS, FUNCTION_SOURCES } from "@pokedojo/types";
import { describe, expect, it } from "vitest";

import {
  CARD_FUNCTION_DEFINITIONS,
  isSourceAllowedForVerb,
  isTargetAllowedForVerb,
  renderTaxonomyPrompt,
} from "./taxonomy.js";

describe("CARD_FUNCTION_DEFINITIONS", () => {
  it("has exactly one definition per verb with valid sources and examples", () => {
    expect(CARD_FUNCTION_DEFINITIONS).toHaveLength(CARD_FUNCTION_VERBS.length);

    const seen = new Set<string>();
    for (const def of CARD_FUNCTION_DEFINITIONS) {
      expect(CARD_FUNCTION_VERBS).toContain(def.verb);
      expect(seen.has(def.verb)).toBe(false);
      seen.add(def.verb);
      expect(def.definition.length).toBeGreaterThan(0);
      expect(def.examples.length).toBeGreaterThan(0);
      for (const source of def.sources) {
        expect(FUNCTION_SOURCES).toContain(source);
      }
    }
  });
});

describe("isSourceAllowedForVerb", () => {
  it("permits a valid source for a verb", () => {
    expect(isSourceAllowedForVerb("gust", "supporter")).toBe(true);
    expect(isSourceAllowedForVerb("snipe", "attack")).toBe(true);
    expect(isSourceAllowedForVerb("draw", "supporter")).toBe(true);
  });

  it("allows attack-sourced gust (Hariyama-style forced switch)", () => {
    expect(isSourceAllowedForVerb("gust", "attack")).toBe(true);
  });

  it("rejects an incoherent source for a verb", () => {
    expect(isSourceAllowedForVerb("gust", "energy")).toBe(false);
    expect(isSourceAllowedForVerb("snipe", "supporter")).toBe(false);
    expect(isSourceAllowedForVerb("draw", "tool")).toBe(false);
    expect(isSourceAllowedForVerb("ramp", "tool")).toBe(false);
  });
});

describe("renderTaxonomyPrompt", () => {
  it("renders every verb's definition", () => {
    const prompt = renderTaxonomyPrompt();
    for (const def of CARD_FUNCTION_DEFINITIONS) {
      expect(prompt).toContain(def.verb);
    }
    expect(prompt).toContain("snipe");
  });

  it("is non-empty and deterministic", () => {
    expect(renderTaxonomyPrompt()).toBe(renderTaxonomyPrompt());
    expect(renderTaxonomyPrompt().length).toBeGreaterThan(0);
  });

  it("renders target vocabularies so lock subtypes stay distinct", () => {
    const prompt = renderTaxonomyPrompt();
    expect(prompt).toContain("(targets: item, ability, retreat, attack, tool, supporter)");
  });
});

describe("lock targets", () => {
  it("declares the complete lock target vocabulary", () => {
    const lock = CARD_FUNCTION_DEFINITIONS.find((d) => d.verb === "lock");
    expect(lock?.targets).toEqual(["item", "ability", "retreat", "attack", "tool", "supporter"]);
  });
});

describe("isTargetAllowedForVerb", () => {
  it("permits a listed target for a closed-vocabulary verb", () => {
    expect(isTargetAllowedForVerb("lock", "item")).toBe(true);
    expect(isTargetAllowedForVerb("lock", "attack")).toBe(true);
    expect(isTargetAllowedForVerb("lock", "tool")).toBe(true);
    expect(isTargetAllowedForVerb("lock", "supporter")).toBe(true);
    expect(isTargetAllowedForVerb("lock", "retreat")).toBe(true);
    expect(isTargetAllowedForVerb("gust", "opponent-pokemon")).toBe(true);
    expect(isTargetAllowedForVerb("snipe", "opponent-bench-pokemon")).toBe(true);
    expect(isTargetAllowedForVerb("snipe", "opponent-pokemon")).toBe(true);
  });

  it("rejects an off-vocabulary target for a closed-vocabulary verb", () => {
    expect(isTargetAllowedForVerb("lock", "energy")).toBe(false);
    expect(isTargetAllowedForVerb("lock", "opponent-pokemon")).toBe(false);
    expect(isTargetAllowedForVerb("gust", "energy")).toBe(false);
    expect(isTargetAllowedForVerb("accel", "opponent-pokemon")).toBe(false);
  });

  it("permits any target for an open-vocabulary verb (no targets declared)", () => {
    expect(isTargetAllowedForVerb("draw", "anything")).toBe(true);
    expect(isTargetAllowedForVerb("recover", "energy")).toBe(true);
  });
});
