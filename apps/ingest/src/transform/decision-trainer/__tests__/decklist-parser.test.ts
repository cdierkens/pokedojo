import { describe, expect, it } from "vitest";

import { parseDecklistLine, parseDecklistsFromTranscript, toPassContextDecklists } from "../decklist-parser.js";

/** Card ids the parser produced under its retired hand-copied set table. */
const LEGACY_SET_IDS: readonly (readonly [string, string])[] = [
  ["ASC", "me02.5"],
  ["CRI", "me04"],
  ["DRI", "sv10"],
  ["JTG", "sv09"],
  ["MEE", "mee"],
  ["MEG", "me01"],
  ["MEP", "mep"],
  ["PFL", "me02"],
  ["POR", "me03"],
  ["PRE", "sv08.5"],
  ["SCR", "sv07"],
  ["SFA", "sv06.5"],
  ["SSP", "sv08"],
  ["TEF", "sv05"],
  ["TWM", "sv06"],
];

describe("set code resolution via the generated catalog", () => {
  it.each(LEGACY_SET_IDS)("still produces the legacy card id for %s", (setCode, tcgdexId) => {
    expect(parseDecklistLine(`1 Card ${setCode} 7`)?.cardId).toBe(`${tcgdexId}-007`);
  });

  it("resolves a set that the retired table never listed", () => {
    expect(parseDecklistLine("1 Arven SVI 166")?.cardId).toBe("sv01-166");
  });

  it("pads with the set's catalog width rather than a fixed 3", () => {
    expect(parseDecklistLine("1 Card AOR 7")?.cardId).toBe("xy7-7");
  });

  it("degrades to the raw lowercase form for an unknown set code", () => {
    expect(parseDecklistLine("1 Mystery ZZZ 12")).toEqual({ cardId: "zzz-12", count: 1, name: "Mystery" });
  });
});

describe("parseDecklistLine", () => {
  it("parses a standard line with known set code", () => {
    const result = parseDecklistLine("4 Dreepy ASC 158");
    expect(result).toEqual({ cardId: "me02.5-158", count: 4, name: "Dreepy" });
  });

  it("zero-pads number to 3 digits", () => {
    const result = parseDecklistLine("2 Duskull PRE 35");
    expect(result).toEqual({ cardId: "sv08.5-035", count: 2, name: "Duskull" });
  });

  it("handles multi-word card names", () => {
    const result = parseDecklistLine("4 Lillie's Determination MEG 119");
    expect(result).toEqual({ cardId: "me01-119", count: 4, name: "Lillie's Determination" });
  });

  it("handles card names with 'ex'", () => {
    const result = parseDecklistLine("3 Dragapult ex ASC 160");
    expect(result).toEqual({ cardId: "me02.5-160", count: 3, name: "Dragapult ex" });
  });

  it("handles energy cards", () => {
    const result = parseDecklistLine("3 Psychic Energy MEE 5");
    expect(result).toEqual({ cardId: "mee-005", count: 3, name: "Psychic Energy" });
  });

  it("returns null for empty lines", () => {
    expect(parseDecklistLine("")).toBeNull();
    expect(parseDecklistLine("   ")).toBeNull();
  });

  it("returns null for non-matching lines", () => {
    expect(parseDecklistLine("**Pokémon: 22**")).toBeNull();
    expect(parseDecklistLine("### Nicholas Moffitt")).toBeNull();
  });
});

describe("parseDecklistsFromTranscript", () => {
  const SAMPLE_TRANSCRIPT = `# LA Regionals

## Transcription

Turn 1 stuff here...

## Decklists

### Nicholas Moffitt (Dragapult)

**Pokémon: 22**
4 Dreepy ASC 158
3 Dragapult ex ASC 160
2 Duskull PRE 35

**Trainer: 30**
4 Lillie's Determination MEG 119
4 Ultra Ball MEG 131

**Energy: 8**
3 Psychic Energy MEE 5

### Xavier Phelan (Mega Lucario Hariyama)

**Pokémon: 15**
3 Riolu MEG 76
3 Mega Lucario ex MEG 77

**Trainer: 34**
4 Fighting Gong MEG 116

**Energy: 11**
9 Fighting Energy MEE 6
`;

  it("parses both players' decklists", () => {
    const result = parseDecklistsFromTranscript(SAMPLE_TRANSCRIPT);
    expect(result.playerA.length).toBe(6); // 3 pokemon + 2 trainer + 1 energy
    expect(result.playerB.length).toBe(4); // 2 pokemon + 1 trainer + 1 energy
  });

  it("correctly assigns player A as first player", () => {
    const result = parseDecklistsFromTranscript(SAMPLE_TRANSCRIPT);
    expect(result.playerA[0]).toEqual({ cardId: "me02.5-158", count: 4, name: "Dreepy" });
  });

  it("correctly assigns player B as second player", () => {
    const result = parseDecklistsFromTranscript(SAMPLE_TRANSCRIPT);
    expect(result.playerB[0]).toEqual({ cardId: "me01-076", count: 3, name: "Riolu" });
  });
});

describe("toPassContextDecklists", () => {
  it("strips count field", () => {
    const parsed = {
      playerA: [{ cardId: "me02.5-158", count: 4, name: "Dreepy" }],
      playerB: [{ cardId: "me01-076", count: 3, name: "Riolu" }],
    };
    const result = toPassContextDecklists(parsed);
    expect(result.playerA[0]).toEqual({ cardId: "me02.5-158", name: "Dreepy" });
    expect(result.playerB[0]).toEqual({ cardId: "me01-076", name: "Riolu" });
  });
});
