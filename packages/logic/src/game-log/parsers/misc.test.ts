import { describe, expect, it } from "vitest";

import { miscMatchers } from "./misc.js";

const baseCtx = {
  chunkActor: "cdierkens",
  currentPrimary: null,
  selfHandle: "cdierkens",
  turnNumber: 5,
};

function run(text: string, kind: "primary" | "sub" = "primary") {
  const line = { indent: kind === "sub" ? 2 : 0, kind, lineNumber: 1, text };
  for (const matcher of miscMatchers) {
    const entry = matcher({ bullets: [], line }, baseCtx);
    if (entry) return entry;
  }
  return null;
}

describe("misc matchers — menu, game end", () => {
  it("parses MENU_CHOICE (sub)", () => {
    expect(run("cdierkens chose Trifrost", "sub")).toEqual({
      kind: "MENU_CHOICE",
      meta: { choice: "Trifrost", context: "" },
      player: "self",
      turnNumber: 5,
    });
  });

  it("parses TURN_END", () => {
    expect(run("cdierkens ended their turn.")).toEqual({
      kind: "TURN_END",
      meta: {},
      player: "self",
      turnNumber: 5,
    });
  });

  it("parses WIN (self)", () => {
    expect(run("All Prize cards taken. cdierkens wins.")).toEqual({
      kind: "WIN",
      meta: {},
      player: "self",
      turnNumber: 5,
    });
  });

  it("parses WIN (opponent -> LOSE from self perspective)", () => {
    expect(run("All Prize cards taken. Wonder_Squid wins.")).toEqual({
      kind: "LOSE",
      meta: {},
      player: "self",
      turnNumber: 5,
    });
  });

  it("returns null for unrelated lines", () => {
    expect(run("cdierkens played Ultra Ball.")).toBeNull();
  });

  it("parses CONCEDE (self wins after opponent concedes)", () => {
    expect(run("Wonder_Squid conceded. cdierkens wins.")).toEqual({
      kind: "WIN",
      meta: { conceded: true },
      player: "self",
      turnNumber: 5,
    });
  });

  it("parses CONCEDE (self concedes -> LOSE)", () => {
    expect(run("cdierkens conceded. Wonder_Squid wins.")).toEqual({
      kind: "LOSE",
      meta: { conceded: true },
      player: "self",
      turnNumber: 5,
    });
  });
});
