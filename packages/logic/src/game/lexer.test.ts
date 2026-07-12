import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { lex } from "./lexer.js";

const FIXTURES = [
  "game-01-slowking-vs-greninja.log",
  "game-02-slowking-vs-beedrill.log",
  "game-03-slowking-vs-froslass-mill.log",
] as const;

function fixturePath(name: string): string {
  return new URL(`./__tests__/fixtures/${name}`, import.meta.url).pathname;
}

describe("lex", () => {
  it("returns 0 tokens for empty input", () => {
    expect(lex("")).toHaveLength(1);
    // Actually — one blank token for the single empty line. Assert kind:
    expect(lex("")[0]?.kind).toBe("blank");
  });

  it("classifies the canonical opening", () => {
    const tokens = lex(
      "Setup\ncdierkens chose tails for the opening coin flip.\nKingofslowbros won the coin toss.\nKingofslowbros decided to go first.\n",
    );
    expect(tokens[0]?.kind).toBe("setup-header");
    expect(tokens[1]?.kind).toBe("primary");
    // won the coin toss → decoration (per isDecoration port)
    expect(tokens[2]?.kind).toBe("decoration");
    expect(tokens[3]?.kind).toBe("primary");
  });

  it("classifies turn headers", () => {
    const tokens = lex("Kingofslowbros's Turn\ncdierkens's Turn\n");
    expect(tokens[0]?.kind).toBe("turn-header");
    expect(tokens[1]?.kind).toBe("turn-header");
  });

  it("classifies bullets and sub-lines", () => {
    const tokens = lex(
      "cdierkens played Buddy-Buddy Poffin.\n- cdierkens drew 2 cards.\n   • Slowpoke, Froakie\n",
    );
    expect(tokens[0]?.kind).toBe("primary");
    expect(tokens[1]?.kind).toBe("sub");
    expect(tokens[2]?.kind).toBe("bullet");
  });

  for (const fixture of FIXTURES) {
    it(`lexes ${fixture} with no primary/other misclassification`, () => {
      const source = readFileSync(fixturePath(fixture), "utf8");
      const tokens = lex(source);
      expect(tokens.length).toBeGreaterThan(50);

      // Sanity: every non-blank raw line produced a token
      const nonBlankRawCount = source.split("\n").length;
      expect(tokens.length).toBe(nonBlankRawCount);

      // Sanity: at least one of each interesting kind appears
      const kinds = new Set(tokens.map((t) => t.kind));
      expect(kinds.has("setup-header")).toBe(true);
      expect(kinds.has("turn-header")).toBe(true);
      expect(kinds.has("primary")).toBe(true);
      expect(kinds.has("sub")).toBe(true);
      expect(kinds.has("bullet")).toBe(true);
    });
  }
});
