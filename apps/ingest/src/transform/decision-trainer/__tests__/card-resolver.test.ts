import { describe, expect, it } from "vitest";

import { resolveCardRef, resolveCardRefs } from "../card-resolver.js";

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const decklists = {
  playerA: [
    { cardId: "sv6-92", name: "Dreepy" },
    { cardId: "sv6-93", name: "Drakloak" },
    { cardId: "sv6-94", name: "Dragapult ex" },
    { cardId: "sv6-161", name: "Buddy-Buddy Poffin" },
    { cardId: "sv7-91", name: "Lillie's Clefairy" },
    { cardId: "sv4-89", name: "Psychic Energy" },
  ],
  playerB: [
    { cardId: "sv5-108", name: "Mega Lucario ex" },
    { cardId: "sv5-66", name: "Riolu" },
    { cardId: "sv5-67", name: "Lucario" },
  ],
};

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("resolveCardRef", () => {
  it("resolves exact match from playerA decklist", () => {
    const result = resolveCardRef("Dreepy", decklists, "a");
    expect(result).toEqual({ cardId: "sv6-92", name: "Dreepy" });
  });

  it("resolves exact match from playerB decklist", () => {
    const result = resolveCardRef("Mega Lucario ex", decklists, "b");
    expect(result).toEqual({ cardId: "sv5-108", name: "Mega Lucario ex" });
  });

  it("falls back to searching both decklists when not in own deck", () => {
    // playerA referencing an opponent's card (e.g. KO'd their active)
    const result = resolveCardRef("Mega Lucario ex", decklists, "a");
    expect(result).toEqual({ cardId: "sv5-108", name: "Mega Lucario ex" });
  });

  it("handles case-insensitive matching", () => {
    const result = resolveCardRef("dreepy", decklists, "a");
    expect(result).toEqual({ cardId: "sv6-92", name: "Dreepy" });
  });

  it("handles partial/fuzzy match (missing 'ex' suffix)", () => {
    const result = resolveCardRef("Dragapult", decklists, "a");
    expect(result).toEqual({ cardId: "sv6-94", name: "Dragapult ex" });
  });

  it("returns fallback CardRef with empty cardId when unresolvable", () => {
    const result = resolveCardRef("Totally Unknown Card", decklists, "a");
    expect(result).toEqual({ cardId: "", name: "Totally Unknown Card" });
  });
});

describe("resolveCardRefs", () => {
  it("resolves multiple card names to CardRefs", () => {
    const names = ["Dreepy", "Buddy-Buddy Poffin", "Psychic Energy"];
    const result = resolveCardRefs(names, decklists, "a");
    expect(result).toEqual([
      { cardId: "sv6-92", name: "Dreepy" },
      { cardId: "sv6-161", name: "Buddy-Buddy Poffin" },
      { cardId: "sv4-89", name: "Psychic Energy" },
    ]);
  });

  it("returns empty array for empty input", () => {
    const result = resolveCardRefs([], decklists, "a");
    expect(result).toEqual([]);
  });
});
