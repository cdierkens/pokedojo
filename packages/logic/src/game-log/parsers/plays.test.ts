import { describe, expect, it } from "vitest";

import { playMatchers } from "./plays.js";

const ctx = { chunkActor: "cdierkens", currentPrimary: null, selfHandle: "cdierkens", turnNumber: 1 };

function run(text: string) {
  const line = { indent: 0, kind: "primary" as const, lineNumber: 1, text };
  for (const matcher of playMatchers) {
    const entry = matcher({ bullets: [], line }, ctx);
    if (entry) return entry;
  }
  return null;
}

describe("play matchers", () => {
  it("parses PLAY_POKEMON to Active Spot", () => {
    expect(run("Wonder_Squid played Celebi to the Active Spot.")).toEqual({
      kind: "PLAY_POKEMON",
      meta: { cardName: "Celebi", position: "active" },
      player: "opponent",
      turnNumber: 1,
    });
  });

  it("parses PLAY_POKEMON to Bench", () => {
    expect(run("cdierkens played Slowpoke to the Bench.")).toEqual({
      kind: "PLAY_POKEMON",
      meta: { cardName: "Slowpoke", position: "bench" },
      player: "self",
      turnNumber: 1,
    });
  });

  it("parses PLAY_STADIUM", () => {
    expect(
      run("Wonder_Squid played Forest of Vitality to the Stadium spot."),
    ).toEqual({
      kind: "PLAY_STADIUM",
      meta: { cardName: "Forest of Vitality" },
      player: "opponent",
      turnNumber: 1,
    });
  });

  it("parses PLAY_ITEM (fallback)", () => {
    expect(run("cdierkens played Ultra Ball.")).toEqual({
      kind: "PLAY_ITEM",
      meta: { cardName: "Ultra Ball" },
      player: "self",
      turnNumber: 1,
    });
  });

  it("parses multi-word card names", () => {
    expect(run("Wonder_Squid played Buddy-Buddy Poffin.")).toEqual({
      kind: "PLAY_ITEM",
      meta: { cardName: "Buddy-Buddy Poffin" },
      player: "opponent",
      turnNumber: 1,
    });
  });

  it("returns null for non-play lines", () => {
    expect(run("cdierkens drew a card.")).toBeNull();
  });
});
