import { Effect } from "effect";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { analyzeBattleLog } from "./analyze-battle-log.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const FIXTURES = join(HERE, "__tests__", "fixtures");

const FIXTURE_NAMES = [
  "slowking-vs-beedrill.log",
  "slowking-vs-froslass-mill.log",
  "slowking-vs-greninja.log",
  "dipplin-vs-mega-excadrill.log",
];

function load(name: string): string {
  return readFileSync(join(FIXTURES, name), "utf8");
}

describe("analyzeBattleLog", () => {
  it("resolves the local player from the opening-hand reveal when no name is given", () => {
    const result = Effect.runSync(analyzeBattleLog(load("slowking-vs-beedrill.log")));
    expect(result.locale).toBe("en");
    expect(result.playerName).toBe("cdierkens");
    expect(result.opponentName).toBe("Wonder_Squid");
    expect(result.summary.winner).toBe("self");
    expect(result.archetype).toBeNull();
  });

  it.each(FIXTURE_NAMES)("parses %s with an explicit player name", (fixture) => {
    const result = Effect.runSync(analyzeBattleLog(load(fixture), { playerName: "cdierkens" }));
    expect(result.locale).toBe("en");
    expect(result.playerName).toBe("cdierkens");
    expect(result.opponentName).not.toBeNull();
    expect(result.opponentName).not.toBe("cdierkens");
    expect(result.archetype).toBeNull();
    expect(result.summary.turnCount).toBeGreaterThan(0);
  });

  it("fails with UnmatchedBattleLogLineError on non-log input", () => {
    const exit = Effect.runSyncExit(analyzeBattleLog("Setup\ncdierkens performed some unknown ritual.\n"));
    expect(exit._tag).toBe("Failure");
    if (exit._tag === "Failure") {
      expect(JSON.stringify(exit.cause)).toContain("UnmatchedBattleLogLineError");
    }
  });
});