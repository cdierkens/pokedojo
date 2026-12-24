import { describe, expect, it } from "vitest";

import { isBasicEnergyName } from "./basic-energy.js";

describe("isBasicEnergyName", () => {
  it("accepts all eight basic types in registry, TCG Live, and symbol forms", () => {
    const names = [
      "Grass Energy", "Basic Grass Energy", "Basic {G} Energy",
      "Fire Energy", "Basic Fire Energy", "Basic {R} Energy",
      "Water Energy", "Basic Water Energy", "Basic {W} Energy",
      "Lightning Energy", "Basic Lightning Energy", "Basic {L} Energy",
      "Psychic Energy", "Basic Psychic Energy", "Basic {P} Energy",
      "Fighting Energy", "Basic Fighting Energy", "Basic {F} Energy",
      "Darkness Energy", "Basic Darkness Energy", "Basic {D} Energy",
      "Metal Energy", "Basic Metal Energy", "Basic {M} Energy",
      "  basic grass energy  ",
      "BASIC {G} ENERGY",
    ];
    for (const name of names) {
      expect(isBasicEnergyName(name), name).toBe(true);
    }
  });

  it("rejects special energy and other cards", () => {
    for (const name of ["Double Turbo Energy", "Special Darkness Energy", "Ultra Ball", "Basic Energy"]) {
      expect(isBasicEnergyName(name), name).toBe(false);
    }
  });
});
