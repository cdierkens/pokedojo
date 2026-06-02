import { describe, expect, it } from "vitest";

import { isOnTopic } from "./content-filter.js";

describe("isOnTopic", () => {
  describe("blocks off-topic games", () => {
    it.each([
      ["Pokemon TCG Pocket New Set Reveal", "pocket"],
      ["Digimon Meta Analysis 2026", "digimon"],
      ["Yu-Gi-Oh! Master Duel Update", "yu-gi-oh"],
      ["Yugioh deck guide for beginners", "yugioh"],
      ["MTG Standard is broken", "mtg"],
      ["Magic The Gathering Worlds", "magic the gathering"],
      ["Hearthstone Battlegrounds patch", "hearthstone"],
      ["One Piece Card Game meta shift", "one piece"],
      ["Flesh and Blood is rising fast", "flesh and blood"],
      ["Disney Lorcana Set 5 Review", "lorcana"],
      ["Cardfight Vanguard Dear Days", "vanguard"],
    ])("blocks: %s", (title, expectedTerm) => {
      const result = isOnTopic(title);
      expect(result.pass).toBe(false);
      expect(result.reason).toContain(expectedTerm);
    });
  });

  describe("allows TCG content", () => {
    it.each([
      "Gardevoir ex Wins NAIC 2026",
      "Top 8 Decklists from Melbourne Regional",
      "Charizard ex Guide for Standard",
      "Pokemon TCG Live Patch Notes",
      "PTCGO client getting shut down",
      "New set reveals for Stellar Crown",
    ])("passes: %s", (title) => {
      expect(isOnTopic(title).pass).toBe(true);
    });
  });

  describe("allowlist overrides blocklist", () => {
    it("allows 'tcg live' even when title mentions pocket", () => {
      expect(
        isOnTopic("Pokemon TCG Live patch adds Pocket-style animations").pass,
      ).toBe(true);
    });

    it("allows 'ptcgo' references", () => {
      expect(isOnTopic("PTCGO migration guide").pass).toBe(true);
    });
  });

  describe("word boundary matching", () => {
    it("does not block 'rocket' matching 'pocket'", () => {
      expect(isOnTopic("Team Rocket Returns Set Review").pass).toBe(true);
    });

    it("does not block 'vanguard' inside other words", () => {
      expect(isOnTopic("Avanguardia tournament report").pass).toBe(true);
    });
  });

  describe("case insensitive", () => {
    it("blocks DIGIMON", () => {
      expect(isOnTopic("DIGIMON Card Game 2026").pass).toBe(false);
    });

    it("blocks Pokemon TCG POCKET", () => {
      expect(isOnTopic("Pokemon TCG POCKET meta").pass).toBe(false);
    });
  });
});
