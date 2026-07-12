import { describe, expect, it } from "vitest";

import { drawMatchers } from "./draws.js";

const baseCtx = {
  chunkActor: "cdierkens",
  currentPrimary: null,
  selfHandle: "cdierkens",
  turnNumber: 1,
};

function run(
  text: string,
  opts: {
    bullets?: string[];
    currentPrimary?: null | string;
    kind?: "primary" | "sub";
  } = {},
) {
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
  for (const matcher of drawMatchers) {
    const entry = matcher({ bullets: bulletTokens, line }, ctx);
    if (entry) return entry;
  }
  return null;
}

describe("draw matchers", () => {
  it("parses DRAW_FOR_TURN with known card", () => {
    expect(run("cdierkens drew Basic Psychic Energy.")).toEqual({
      kind: "DRAW_FOR_TURN",
      meta: { count: 1, revealed: ["Basic Psychic Energy"] },
      player: "self",
      turnNumber: 1,
    });
  });

  it("parses DRAW_FOR_TURN with opaque 'a card'", () => {
    expect(run("Wonder_Squid drew a card.")).toEqual({
      kind: "DRAW_FOR_TURN",
      meta: { count: 1, revealed: [] },
      player: "opponent",
      turnNumber: 1,
    });
  });

  it("parses DRAW_EFFECT — sub with count + bullet", () => {
    expect(
      run("cdierkens drew 2 cards.", {
        bullets: ["Fezandipiti ex, Poké Pad"],
        currentPrimary: "cdierkens's Mega Kangaskhan ex used Run Errand.",
        kind: "sub",
      }),
    ).toEqual({
      kind: "DRAW_EFFECT",
      meta: {
        count: 2,
        revealed: ["Fezandipiti ex", "Poké Pad"],
        source: "cdierkens's Mega Kangaskhan ex used Run Errand.",
      },
      player: "self",
      turnNumber: 1,
    });
  });

  it("parses DRAW_EFFECT — single named card sub", () => {
    expect(
      run("Wonder_Squid drew Weedle.", {
        currentPrimary: "Wonder_Squid played Bug Catching Set.",
        kind: "sub",
      }),
    ).toEqual({
      kind: "DRAW_EFFECT",
      meta: {
        count: 1,
        revealed: ["Weedle"],
        source: "Wonder_Squid played Bug Catching Set.",
      },
      player: "opponent",
      turnNumber: 1,
    });
  });

  it("parses DRAW_EFFECT — 'drew and played to Bench'", () => {
    expect(
      run("Wonder_Squid drew Dunsparce and played it to the Bench.", {
        currentPrimary: "Wonder_Squid played Buddy-Buddy Poffin.",
        kind: "sub",
      }),
    ).toEqual({
      kind: "DRAW_EFFECT",
      meta: {
        count: 1,
        revealed: ["Dunsparce"],
        source: "Wonder_Squid played Buddy-Buddy Poffin.",
      },
      player: "opponent",
      turnNumber: 1,
    });
  });

  it("parses DRAW_EFFECT with empty source when no primary tracked", () => {
    expect(
      run("cdierkens drew 3 cards.", { kind: "sub" }),
    ).toEqual({
      kind: "DRAW_EFFECT",
      meta: { count: 3, revealed: [], source: "" },
      player: "self",
      turnNumber: 1,
    });
  });

  it("does not match play or attach lines", () => {
    expect(run("cdierkens played Ultra Ball.")).toBeNull();
  });
});
