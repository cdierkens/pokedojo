import { Cause, Effect, Exit } from "effect";
import { describe, expect, it } from "vitest";

import { tokenize } from "./tokenizer.js";

const SIMPLE_LOG = `Setup
Wonder_Squid chose tails for the opening coin flip.
cdierkens won the coin toss.

cdierkens's Turn
cdierkens drew Basic Psychic Energy.
- cdierkens shuffled their deck.

Wonder_Squid's Turn
Wonder_Squid drew a card.
Wonder_Squid ended their turn.`;

const run = (input: string) => Effect.runSync(tokenize(input));

describe("tokenize", () => {
  it("splits into chunks per turn header", () => {
    const chunks = run(SIMPLE_LOG);
    expect(chunks).toHaveLength(3);
  });

  it("identifies the Setup section with turnNumber 0 and null actor", () => {
    const [setup] = run(SIMPLE_LOG);
    expect(setup.turnNumber).toBe(0);
    expect(setup.actor).toBeNull();
    expect(setup.header).toBe("Setup");
  });

  it("numbers subsequent turns 1, 2, ... in order", () => {
    const [, turn1, turn2] = run(SIMPLE_LOG);
    expect(turn1.turnNumber).toBe(1);
    expect(turn1.actor).toBe("cdierkens");
    expect(turn2.turnNumber).toBe(2);
    expect(turn2.actor).toBe("Wonder_Squid");
  });

  it("carries body lines with lineNumber, kind, and text", () => {
    const [setup] = run(SIMPLE_LOG);
    expect(setup.lines).toEqual([
      { kind: "primary", lineNumber: 2, text: "Wonder_Squid chose tails for the opening coin flip." },
      { kind: "primary", lineNumber: 3, text: "cdierkens won the coin toss." },
    ]);
  });

  it("classifies indented dash lines as 'sub'", () => {
    const [, turn1] = run(SIMPLE_LOG);
    expect(turn1.lines[0]).toEqual({
      kind: "primary",
      lineNumber: 6,
      text: "cdierkens drew Basic Psychic Energy.",
    });
    expect(turn1.lines[1]).toEqual({
      kind: "sub",
      lineNumber: 7,
      text: "cdierkens shuffled their deck.",
    });
  });

  it("classifies bullet lines as 'bullet' and preserves comma list intact", () => {
    const withBullets = `Setup
cdierkens drew 7 cards for the opening hand.
- 7 drawn cards.
   • Ultra Ball, Slowpoke, Kyurem`;
    const [chunk] = run(withBullets);
    expect(chunk.lines).toEqual([
      { kind: "primary", lineNumber: 2, text: "cdierkens drew 7 cards for the opening hand." },
      { kind: "sub", lineNumber: 3, text: "7 drawn cards." },
      { kind: "bullet", lineNumber: 4, text: "Ultra Ball, Slowpoke, Kyurem" },
    ]);
  });

  it("handles CRLF line endings", () => {
    const crlf = SIMPLE_LOG.replace(/\n/g, "\r\n");
    const chunks = run(crlf);
    expect(chunks).toHaveLength(3);
    expect(chunks[0].lines[0].text).toBe("Wonder_Squid chose tails for the opening coin flip.");
  });

  it("returns empty array on empty input", () => {
    expect(run("")).toEqual([]);
    expect(run("   \n\n  ")).toEqual([]);
  });

  it("fails with TokenizeError when a body line appears before any header", () => {
    const noHeader = "cdierkens drew a card.\n";
    const exit = Effect.runSyncExit(tokenize(noHeader));
    expect(Exit.isFailure(exit)).toBe(true);
    if (Exit.isFailure(exit)) {
      const failure = Cause.failureOption(exit.cause);
      expect(failure._tag).toBe("Some");
      if (failure._tag === "Some") {
        expect(failure.value._tag).toBe("TokenizeError");
        expect(failure.value.message).toContain("before any turn header");
      }
    }
  });
});
