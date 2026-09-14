import { SET_BY_LIVE_CODE } from "@pokedojo/logic";
import { describe, expect, it } from "vitest";

import { parseDecklistLine, parseDecklistsFromTranscript, SET_CODE_TO_TCGDEX, toPassContextDecklists } from "../decklist-parser.js";

describe("SET_CODE_TO_TCGDEX", () => {
  it("stays in sync with the generated set catalog in packages/logic", () => {
    for (const [setCode, tcgdexId] of Object.entries(SET_CODE_TO_TCGDEX)) {
      expect(SET_BY_LIVE_CODE.get(setCode)?.tcgdexId).toBe(tcgdexId);
    }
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
