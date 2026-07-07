import { describe, expect, it } from "vitest";

import { deckMatchers } from "./deck.js";

const baseCtx = {
  chunkActor: "cdierkens",
  currentPrimary: null,
  selfHandle: "cdierkens",
  turnNumber: 2,
};

function run(text: string, opts: { bullets?: string[]; currentPrimary?: string } = {}) {
  const line = { indent: 2, kind: "sub" as const, lineNumber: 1, text };
  const bulletTokens = (opts.bullets ?? []).map((b, i) => ({
    indent: 4,
    kind: "bullet" as const,
    lineNumber: 2 + i,
    text: b,
  }));
  const ctx = { ...baseCtx, currentPrimary: opts.currentPrimary ?? null };
  for (const matcher of deckMatchers) {
    const entry = matcher({ bullets: bulletTokens, line }, ctx);
    if (entry) return entry;
  }
  return null;
}

describe("deck manipulation matchers", () => {
  it("parses SHUFFLE (deck)", () => {
    expect(run("cdierkens shuffled their deck.")).toEqual({
      kind: "SHUFFLE",
      meta: {},
      player: "self",
      turnNumber: 2,
    });
  });

  it("parses SHUFFLE (card into deck)", () => {
    expect(run("Wonder_Squid shuffled a card into their deck.")).toEqual({
      kind: "SHUFFLE",
      meta: {},
      player: "opponent",
      turnNumber: 2,
    });
  });

  it("parses PUT_ON_TOP", () => {
    expect(
      run("cdierkens put Kyurem on top of their deck.", {
        currentPrimary: "cdierkens played Academy at Night.",
      }),
    ).toEqual({
      kind: "PUT_ON_TOP",
      meta: {
        cardName: "Kyurem",
        source: "cdierkens played Academy at Night.",
      },
      player: "self",
      turnNumber: 2,
    });
  });

  it("parses PUT_ON_BOTTOM with count", () => {
    expect(
      run("Wonder_Squid put 8 cards on the bottom of their deck.", {
        currentPrimary: "Wonder_Squid played Special Red Card.",
      }),
    ).toEqual({
      kind: "PUT_ON_BOTTOM",
      meta: {
        count: 8,
        source: "Wonder_Squid played Special Red Card.",
      },
      player: "opponent",
      turnNumber: 2,
    });
  });

  it("parses RECOVER_TO_HAND with bullet", () => {
    expect(
      run("cdierkens moved cdierkens's 3 cards to their hand.", {
        bullets: ["Metagross, Slowpoke, Slowking"],
        currentPrimary: "cdierkens played Lana's Aid.",
      }),
    ).toEqual({
      kind: "RECOVER_TO_HAND",
      meta: {
        cardNames: ["Metagross", "Slowpoke", "Slowking"],
        source: "cdierkens played Lana's Aid.",
      },
      player: "self",
      turnNumber: 2,
    });
  });

  it("parses RECOVER_TO_HAND single card", () => {
    expect(
      run("cdierkens moved cdierkens's Slowking to their hand.", {
        currentPrimary: "cdierkens played Night Stretcher.",
      }),
    ).toEqual({
      kind: "RECOVER_TO_HAND",
      meta: {
        cardNames: ["Slowking"],
        source: "cdierkens played Night Stretcher.",
      },
      player: "self",
      turnNumber: 2,
    });
  });

  it("returns null for non-deck lines", () => {
    expect(run("cdierkens played Ultra Ball.")).toBeNull();
  });
});
