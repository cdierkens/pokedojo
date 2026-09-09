/**
 * pickBestPrint — score card prints against kata explanation text and
 * pick the one whose card text best matches the kata's mechanic.
 *
 * Used by the kata auditor to resolve name collisions in Standard (e.g.
 * "Miraidon" has 5+ prints; only some do spread damage).
 */
import { describe, expect, it } from "vitest";

import type { ResolvedCard } from "../card-registry/types.js";

import { pickBestPrint } from "./pick-best-print.js";

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const miraidonBase = (
  overrides: {
    attacks?: readonly { effect: string; name: string }[];
    ref?: { collectorNumber: string; setCode: string };
    set?: { liveCode: string; name: string };
  } = {},
): ResolvedCard => ({
  attacks: overrides.attacks ?? [],
  legality: { expanded: true, standard: true },
  name: "Miraidon",
  ref: overrides.ref ?? { collectorNumber: "121", setCode: "TEF" },
  regulationMark: "H",
  set: {
    liveCode: overrides.set?.liveCode ?? "TEF",
    name: overrides.set?.name ?? "Temporal Forces",
    releaseDate: "2024-03-22",
    tcgdexId: "sv05",
  },
  supertype: "Pokémon",
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("pickBestPrint", () => {
  describe("with a single print", () => {
    it("returns that print with score 0 when there's nothing to disambiguate", () => {
      const only = miraidonBase();
      const result = pickBestPrint("some kata text", [only]);
      expect(result?.print).toBe(only);
      expect(result?.tie).toBe(false);
    });

    it("returns null when the prints list is empty", () => {
      const result = pickBestPrint("some kata text", []);
      expect(result).toBeNull();
    });
  });

  describe("with multiple prints and a discriminating kata", () => {
    it("picks the print whose attack effect matches spread-damage kata signal", () => {
      const spreadPrint = miraidonBase({
        attacks: [
          {
            effect: "This attack also does 30 damage to 1 of your opponent's Benched Pokémon.",
            name: "Lightning Laser",
          },
        ],
        ref: { collectorNumber: "13", setCode: "SVP" },
        set: { liveCode: "SVP", name: "SVP Black Star Promos" },
      });
      const vanillaPrint = miraidonBase({
        attacks: [
          { effect: "", name: "Electric Claws" },
          { effect: "", name: "Mach Bolt" },
        ],
        ref: { collectorNumber: "148", setCode: "SVP" },
      });
      const kataText =
        'Effect: does 30 damage to each of your opponent\'s Benched Pokémon. Spread damage attacks (e.g., Miraidon-style) do not check Weakness on Benched targets.';

      const result = pickBestPrint(kataText, [vanillaPrint, spreadPrint]);
      expect(result?.print.ref).toEqual({ collectorNumber: "13", setCode: "SVP" });
      expect(result?.matchedSignals).toContain("damage");
      expect(result?.matchedSignals).toContain("benched");
    });

    it("returns tie=true when two prints score equally", () => {
      const a = miraidonBase({
        attacks: [{ effect: "does 30 damage to a Benched Pokemon", name: "A" }],
        ref: { collectorNumber: "1", setCode: "AAA" },
      });
      const b = miraidonBase({
        attacks: [{ effect: "does 30 damage to a Benched Pokemon", name: "B" }],
        ref: { collectorNumber: "2", setCode: "BBB" },
      });
      const result = pickBestPrint("damage to Benched", [a, b]);
      expect(result?.tie).toBe(true);
    });
  });

  describe("with no matching print", () => {
    it("returns null when no print's card text contains any kata signal", () => {
      const vanilla1 = miraidonBase({
        attacks: [{ effect: "", name: "Tackle" }],
        ref: { collectorNumber: "1", setCode: "AAA" },
      });
      const vanilla2 = miraidonBase({
        attacks: [{ effect: "", name: "Zap" }],
        ref: { collectorNumber: "2", setCode: "BBB" },
      });
      const kataText = "attacks that place damage counters directly on Benched Pokémon";

      const result = pickBestPrint(kataText, [vanilla1, vanilla2]);
      expect(result).toBeNull();
    });
  });

  describe("with ability text", () => {
    it("scores abilities as well as attacks", () => {
      const withAbility = miraidonBase({
        ref: { collectorNumber: "28", setCode: "SVP" },
      });
      const abilityCard: ResolvedCard = {
        ...withAbility,
        abilities: [
          {
            effect: "Once during your turn, you may search your deck for up to 2 Basic Lightning Pokémon.",
            name: "Tandem Unit",
          },
        ],
      };
      const vanilla = miraidonBase({ ref: { collectorNumber: "999", setCode: "AAA" } });
      const kataText = "abilities that let you search your deck for basic Pokemon";

      const result = pickBestPrint(kataText, [vanilla, abilityCard]);
      expect(result?.print.ref).toEqual({ collectorNumber: "28", setCode: "SVP" });
    });
  });
});
