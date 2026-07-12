import { Effect, Exit } from "effect";
import { describe, expect, it } from "vitest";

import { parseGame } from "./parser.js";

describe("parseGame skeleton", () => {
  it("fails on empty input", async () => {
    const exit = await Effect.runPromiseExit(parseGame(""));
    expect(Exit.isFailure(exit)).toBe(true);
  });

  it("returns a Game with turns for non-empty input", async () => {
    const game = await Effect.runPromise(parseGame("Setup\ncdierkens's Turn\n"));
    expect(game.source).toBe("Setup\ncdierkens's Turn\n");
    expect(game.turns).toHaveLength(1);
    expect(game.turns[0].actor).toBe("self");
    expect(game.coverage.totalLines).toBeGreaterThan(0);
  });
});
