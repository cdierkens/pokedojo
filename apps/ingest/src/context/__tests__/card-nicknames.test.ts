import { describe, expect, it } from "vitest";

import {
  CARD_NICKNAMES,
  filterNicknamesForDecklists,
  formatNicknamesForContext,
} from "../card-nicknames.js";

describe("CARD_NICKNAMES", () => {
  it("contains entries with canonical names and at least one nickname", () => {
    expect(CARD_NICKNAMES.length).toBeGreaterThan(0);
    for (const entry of CARD_NICKNAMES) {
      expect(entry.canonicalName).toBeTruthy();
      expect(entry.nicknames.length).toBeGreaterThan(0);
    }
  });
});

describe("filterNicknamesForDecklists", () => {
  it("returns only entries matching provided card names (case-insensitive)", () => {
    const deckCards = ["Charizard ex", "Boss's Orders", "Ultra Ball"];
    const result = filterNicknamesForDecklists(deckCards);

    expect(result.length).toBe(3);
    expect(result.map((e) => e.canonicalName)).toContain("Charizard ex");
    expect(result.map((e) => e.canonicalName)).toContain("Boss's Orders");
    expect(result.map((e) => e.canonicalName)).toContain("Ultra Ball");
  });

  it("returns empty array when no cards match", () => {
    const result = filterNicknamesForDecklists(["Some Unknown Card"]);
    expect(result).toEqual([]);
  });

  it("handles case-insensitive matching", () => {
    const result = filterNicknamesForDecklists(["charizard ex"]);
    expect(result.length).toBe(1);
    expect(result[0].canonicalName).toBe("Charizard ex");
  });
});

describe("formatNicknamesForContext", () => {
  it("returns empty string for empty array", () => {
    expect(formatNicknamesForContext([])).toBe("");
  });

  it("formats entries as markdown list with bold canonical names", () => {
    const entries = [
      { canonicalName: "Charizard ex", nicknames: ["Zard", "Char"] as const },
    ];
    const result = formatNicknamesForContext(entries);

    expect(result).toContain("## Card Nicknames");
    expect(result).toContain("**Charizard ex**");
    expect(result).toContain("Zard, Char");
  });

  it("includes all entries in the output", () => {
    const entries = [
      { canonicalName: "Charizard ex", nicknames: ["Zard"] as const },
      { canonicalName: "Boss's Orders", nicknames: ["Boss"] as const },
    ];
    const result = formatNicknamesForContext(entries);

    expect(result).toContain("Charizard ex");
    expect(result).toContain("Boss's Orders");
  });
});
