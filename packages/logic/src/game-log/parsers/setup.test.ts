import { describe, expect, it } from "vitest";

import { setupMatchers } from "./setup.js";

const ctx = { chunkActor: null, currentPrimary: null, selfHandle: "cdierkens", turnNumber: 0 };

function run(text: string, bullets: string[] = []) {
  const line = { indent: 0, kind: "primary" as const, lineNumber: 1, text };
  const bulletTokens = bullets.map((b, i) => ({
    indent: 4,
    kind: "bullet" as const,
    lineNumber: 2 + i,
    text: b,
  }));
  for (const matcher of setupMatchers) {
    const entry = matcher({ bullets: bulletTokens, line }, ctx);
    if (entry) return entry;
  }
  return null;
}

describe("setup matchers", () => {
  it("parses COIN_FLIP", () => {
    expect(run("Wonder_Squid chose tails for the opening coin flip.")).toEqual({
      kind: "COIN_FLIP",
      meta: { reason: "opening coin flip", result: "tails" },
      player: "opponent",
      turnNumber: 0,
    });
  });

  it("parses TURN_ORDER_CHOICE — first", () => {
    expect(run("cdierkens decided to go first.")).toEqual({
      kind: "TURN_ORDER_CHOICE",
      meta: { goesFirst: true },
      player: "self",
      turnNumber: 0,
    });
  });

  it("parses TURN_ORDER_CHOICE — second", () => {
    expect(run("Wonder_Squid decided to go second.")).toEqual({
      kind: "TURN_ORDER_CHOICE",
      meta: { goesFirst: false },
      player: "opponent",
      turnNumber: 0,
    });
  });

  it("parses OPENING_HAND_DRAW with revealed cards", () => {
    const entry = run("cdierkens drew 7 cards for the opening hand.", [
      "Ultra Ball, Slowpoke, Lillie's Clefairy ex, Ciphermaniac's Codebreaking, Mega Kangaskhan ex, Telepathic Psychic Energy, Kyurem",
    ]);
    expect(entry).toEqual({
      kind: "OPENING_HAND_DRAW",
      meta: {
        count: 7,
        revealed: [
          "Ultra Ball",
          "Slowpoke",
          "Lillie's Clefairy ex",
          "Ciphermaniac's Codebreaking",
          "Mega Kangaskhan ex",
          "Telepathic Psychic Energy",
          "Kyurem",
        ],
      },
      player: "self",
      turnNumber: 0,
    });
  });

  it("parses OPENING_HAND_DRAW without revealed cards (opponent)", () => {
    const entry = run("Wonder_Squid drew 7 cards for the opening hand.");
    expect(entry).toEqual({
      kind: "OPENING_HAND_DRAW",
      meta: { count: 7, revealed: [] },
      player: "opponent",
      turnNumber: 0,
    });
  });

  it("returns null for unrelated lines", () => {
    expect(run("cdierkens played Slowpoke to the Bench.")).toBeNull();
  });
});
