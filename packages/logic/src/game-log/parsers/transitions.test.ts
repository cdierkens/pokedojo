import { describe, expect, it } from "vitest";

import { transitionMatchers } from "./transitions.js";

const ctx = { chunkActor: "cdierkens", currentPrimary: null, selfHandle: "cdierkens", turnNumber: 1 };

function run(text: string) {
  const line = { indent: 0, kind: "primary" as const, lineNumber: 1, text };
  for (const matcher of transitionMatchers) {
    const entry = matcher({ bullets: [], line }, ctx);
    if (entry) return entry;
  }
  return null;
}

describe("transition matchers", () => {
  it("parses ATTACH_ENERGY to bench", () => {
    expect(
      run(
        "cdierkens attached Telepathic Psychic Energy to Slowpoke on the Bench.",
      ),
    ).toEqual({
      kind: "ATTACH_ENERGY",
      meta: {
        energyName: "Telepathic Psychic Energy",
        position: "bench",
        targetName: "Slowpoke",
      },
      player: "self",
      turnNumber: 1,
    });
  });

  it("parses ATTACH_ENERGY to active", () => {
    expect(
      run(
        "Wonder_Squid attached Basic Grass Energy to Beedrill ex in the Active Spot.",
      ),
    ).toEqual({
      kind: "ATTACH_ENERGY",
      meta: {
        energyName: "Basic Grass Energy",
        position: "active",
        targetName: "Beedrill ex",
      },
      player: "opponent",
      turnNumber: 1,
    });
  });

  it("parses PLAY_TOOL (non-energy attach)", () => {
    expect(
      run("cdierkens attached Lucky Helmet to Slowpoke on the Bench."),
    ).toEqual({
      kind: "PLAY_TOOL",
      meta: { cardName: "Lucky Helmet", targetName: "Slowpoke" },
      player: "self",
      turnNumber: 1,
    });
  });

  it("parses EVOLVE on bench", () => {
    expect(
      run("cdierkens evolved Slowpoke to Slowking on the Bench."),
    ).toEqual({
      kind: "EVOLVE",
      meta: { fromName: "Slowpoke", position: "bench", toName: "Slowking" },
      player: "self",
      turnNumber: 1,
    });
  });

  it("parses EVOLVE in active", () => {
    expect(
      run(
        "Wonder_Squid evolved Dunsparce to Dudunsparce in the Active Spot.",
      ),
    ).toEqual({
      kind: "EVOLVE",
      meta: {
        fromName: "Dunsparce",
        position: "active",
        toName: "Dudunsparce",
      },
      player: "opponent",
      turnNumber: 1,
    });
  });

  it("parses RETREAT", () => {
    expect(run("cdierkens retreated Mega Kangaskhan ex to the Bench.")).toEqual(
      {
        kind: "RETREAT",
        meta: { fromName: "Mega Kangaskhan ex" },
        player: "self",
        turnNumber: 1,
      },
    );
  });

  it("parses PROMOTE", () => {
    expect(run("cdierkens's Smoochum is now in the Active Spot.")).toEqual({
      kind: "PROMOTE",
      meta: { toName: "Smoochum" },
      player: "self",
      turnNumber: 1,
    });
  });

  it("returns null for unrelated lines", () => {
    expect(run("cdierkens drew Ultra Ball.")).toBeNull();
  });
});
