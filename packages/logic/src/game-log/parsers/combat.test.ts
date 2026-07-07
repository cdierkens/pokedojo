import { describe, expect, it } from "vitest";

import { combatMatchers } from "./combat.js";

const baseCtx = {
  chunkActor: "cdierkens",
  currentPrimary: null,
  selfHandle: "cdierkens",
  turnNumber: 3,
};

function run(text: string, kind: "primary" | "sub" = "primary") {
  const line = { indent: kind === "sub" ? 2 : 0, kind, lineNumber: 1, text };
  for (const matcher of combatMatchers) {
    const entry = matcher({ bullets: [], line }, baseCtx);
    if (entry) return entry;
  }
  return null;
}

describe("combat matchers", () => {
  it("parses ATTACK with target and damage", () => {
    expect(
      run(
        "cdierkens's Slowking used Seek Inspiration on Wonder_Squid's Celebi for 110 damage.",
      ),
    ).toEqual({
      kind: "ATTACK",
      meta: {
        attackName: "Seek Inspiration",
        breakdown: [],
        damage: 110,
        targetName: "Celebi",
      },
      player: "self",
      turnNumber: 3,
    });
  });

  it("parses ATTACK when target's owner uses curly apostrophe", () => {
    expect(
      run(
        "Wonder_Squid's Beedrill ex used Rumbling Bees on cdierkens\u2019s Slowking for 220 damage.",
      ),
    ).toEqual({
      kind: "ATTACK",
      meta: {
        attackName: "Rumbling Bees",
        breakdown: [],
        damage: 220,
        targetName: "Slowking",
      },
      player: "opponent",
      turnNumber: 3,
    });
  });

  it("parses USE_ABILITY (no target/damage)", () => {
    expect(
      run("Wonder_Squid's Fezandipiti ex used Flip the Script."),
    ).toEqual({
      kind: "USE_ABILITY",
      meta: { abilityName: "Flip the Script", cardName: "Fezandipiti ex" },
      player: "opponent",
      turnNumber: 3,
    });
  });

  it("parses DAMAGE sub-event", () => {
    expect(
      run("Wonder_Squid's Weedle took 110 damage.", "sub"),
    ).toEqual({
      kind: "DAMAGE",
      meta: { amount: 110, targetName: "Weedle" },
      player: "opponent",
      turnNumber: 3,
    });
  });

  it("parses KNOCK_OUT", () => {
    expect(run("Wonder_Squid's Celebi was Knocked Out!")).toEqual({
      kind: "KNOCK_OUT",
      meta: { targetName: "Celebi" },
      player: "opponent",
      turnNumber: 3,
    });
  });

  it("returns null for non-combat lines", () => {
    expect(run("cdierkens played Ultra Ball.")).toBeNull();
  });
});
