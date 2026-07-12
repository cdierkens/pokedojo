import { describe, expect, it } from "vitest";

import { effectMatchers } from "./effects.js";

const baseCtx = {
  chunkActor: "cdierkens",
  currentPrimary: null,
  selfHandle: "cdierkens",
  turnNumber: 2,
};

function run(text: string, opts: { bullets?: string[]; currentPrimary?: string; kind?: "primary" | "sub" } = {}) {
  const line = {
    indent: opts.kind === "sub" ? 2 : 0,
    kind: opts.kind ?? "primary",
    lineNumber: 1,
    text,
  };
  const bulletTokens = (opts.bullets ?? []).map((b, i) => ({
    indent: 4,
    kind: "bullet" as const,
    lineNumber: 2 + i,
    text: b,
  }));
  const ctx = { ...baseCtx, currentPrimary: opts.currentPrimary ?? null };
  for (const matcher of effectMatchers) {
    const entry = matcher({ bullets: bulletTokens, line }, ctx);
    if (entry) return entry;
  }
  return null;
}

describe("discard + effect activation matchers", () => {
  it("parses DISCARD_FROM_HAND single card", () => {
    expect(
      run("cdierkens discarded Kyurem.", {
        currentPrimary: "cdierkens's Slowking used Seek Inspiration.",
        kind: "sub",
      }),
    ).toEqual({
      kind: "DISCARD_FROM_HAND",
      meta: {
        cardNames: ["Kyurem"],
        source: "cdierkens's Slowking used Seek Inspiration.",
      },
      player: "self",
      turnNumber: 2,
    });
  });

  it("parses DISCARD_FROM_HAND with count + bullet", () => {
    expect(
      run("Wonder_Squid discarded 2 cards.", {
        bullets: ["Celebi, Celebi"],
        currentPrimary: "Wonder_Squid played Ultra Ball.",
        kind: "sub",
      }),
    ).toEqual({
      kind: "DISCARD_FROM_HAND",
      meta: {
        cardNames: ["Celebi", "Celebi"],
        source: "Wonder_Squid played Ultra Ball.",
      },
      player: "opponent",
      turnNumber: 2,
    });
  });

  it("parses DISCARD_FROM_POKEMON with count + bullet (sub)", () => {
    expect(
      run("2 cards were discarded from cdierkens's Slowking.", {
        bullets: ["Telepathic Psychic Energy, Basic Psychic Energy"],
        currentPrimary: "cdierkens's Slowking used Seek Inspiration.",
        kind: "sub",
      }),
    ).toEqual({
      kind: "DISCARD_FROM_POKEMON",
      meta: {
        cardNames: ["Telepathic Psychic Energy", "Basic Psychic Energy"],
        fromName: "Slowking",
        source: "cdierkens's Slowking used Seek Inspiration.",
      },
      player: "self",
      turnNumber: 2,
    });
  });

  it("parses DISCARD_FROM_POKEMON single card (primary)", () => {
    expect(
      run("Slowpoke was discarded from cdierkens's Slowking.", {
        kind: "primary",
      }),
    ).toEqual({
      kind: "DISCARD_FROM_POKEMON",
      meta: {
        cardNames: ["Slowpoke"],
        fromName: "Slowking",
        source: "",
      },
      player: "self",
      turnNumber: 2,
    });
  });

  it("parses ITEM_ACTIVATED for energy card", () => {
    expect(run("Telepathic Psychic Energy was activated.")).toEqual({
      kind: "ITEM_ACTIVATED",
      meta: { cardName: "Telepathic Psychic Energy" },
      player: "self",
      turnNumber: 2,
    });
  });

  it("parses ITEM_ACTIVATED for tool (fallback)", () => {
    expect(run("Lucky Helmet was activated.")).toEqual({
      kind: "ITEM_ACTIVATED",
      meta: { cardName: "Lucky Helmet" },
      player: "self",
      turnNumber: 2,
    });
  });

  it("returns null for unrelated lines", () => {
    expect(run("cdierkens played Ultra Ball.")).toBeNull();
  });
});
