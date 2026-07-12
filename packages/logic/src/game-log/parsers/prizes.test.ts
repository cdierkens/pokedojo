import { describe, expect, it } from "vitest";

import { prizeMatchers } from "./prizes.js";

const baseCtx = {
  chunkActor: "cdierkens",
  currentPrimary: null,
  selfHandle: "cdierkens",
  turnNumber: 3,
};

function run(text: string, opts: { currentPrimary?: string } = {}) {
  const line = { indent: 0, kind: "primary" as const, lineNumber: 1, text };
  const ctx = { ...baseCtx, currentPrimary: opts.currentPrimary ?? null };
  for (const matcher of prizeMatchers) {
    const entry = matcher({ bullets: [], line }, ctx);
    if (entry) return entry;
  }
  return null;
}

describe("prize + hand-add matchers", () => {
  it("parses TAKE_PRIZE (multiple)", () => {
    expect(run("cdierkens took 3 Prize cards.")).toEqual({
      kind: "TAKE_PRIZE",
      meta: { count: 3 },
      player: "self",
      turnNumber: 3,
    });
  });

  it("parses TAKE_PRIZE (single)", () => {
    expect(run("Wonder_Squid took a Prize card.")).toEqual({
      kind: "TAKE_PRIZE",
      meta: { count: 1 },
      player: "opponent",
      turnNumber: 3,
    });
  });

  it("parses ADD_TO_HAND (specific card, self)", () => {
    expect(
      run("Academy at Night was added to cdierkens's hand.", {
        currentPrimary: "cdierkens took 3 Prize cards.",
      }),
    ).toEqual({
      kind: "ADD_TO_HAND",
      meta: {
        cardName: "Academy at Night",
        source: "cdierkens took 3 Prize cards.",
      },
      player: "self",
      turnNumber: 3,
    });
  });

  it("parses ADD_TO_HAND (opaque, opponent)", () => {
    expect(run("A card was added to Wonder_Squid's hand.")).toEqual({
      kind: "ADD_TO_HAND",
      meta: { cardName: "", source: "" },
      player: "opponent",
      turnNumber: 3,
    });
  });

  it("returns null for unrelated lines", () => {
    expect(run("cdierkens drew a card.")).toBeNull();
  });
});
