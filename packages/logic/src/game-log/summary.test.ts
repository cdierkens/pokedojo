import { Effect } from "effect";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { parseBattleLog } from "./parse-battle-log.js";
import { deriveGameSummary } from "./summary.js";

const SAMPLE_LOG = readFileSync(
  fileURLToPath(new URL("./__tests__/fixtures/slowking-vs-beedrill.log", import.meta.url)),
  "utf8",
);

describe("deriveGameSummary", () => {
  it("summarises the Slowking vs Beedrill sample", () => {
    const log = Effect.runSync(parseBattleLog(SAMPLE_LOG, { localPlayerName: "cdierkens" }));
    const summary = deriveGameSummary(log, { localPlayerName: "cdierkens" });
    expect(summary).toEqual({
      firstKnockoutBy: "self",
      knockoutsByPlayer: { opponent: 3, self: 5 },
      prizesByPlayer: { opponent: 3, self: 6 },
      totalEntries: summary.totalEntries,
      turnCount: 9,
      winner: "self",
    });
  });

  it("returns a null winner for an unfinished game", () => {
    const log = Effect.runSync(
      parseBattleLog(
        "Setup\ncdierkens chose tails for the opening coin flip.\ncdierkens decided to go first.\n",
        { localPlayerName: "cdierkens" },
      ),
    );
    const summary = deriveGameSummary(log, { localPlayerName: "cdierkens" });
    expect(summary.winner).toBeNull();
    expect(summary.firstKnockoutBy).toBeNull();
    expect(summary.turnCount).toBe(0);
    expect(summary.knockoutsByPlayer).toEqual({ opponent: 0, self: 0 });
  });
});
