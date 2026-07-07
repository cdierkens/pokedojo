import { Effect } from "effect";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { parseGameLog } from "./parser.js";
import { deriveGameSummary } from "./summary.js";

const SAMPLE_LOG = readFileSync(
  fileURLToPath(new URL("./__tests__/fixtures/slowking-vs-beedrill.log", import.meta.url)),
  "utf8",
);

describe("deriveGameSummary", () => {
  it("summarises the Slowking vs Beedrill sample", () => {
    const parsed = Effect.runSync(parseGameLog(SAMPLE_LOG, "cdierkens"));
    const summary = deriveGameSummary(parsed);
    expect(summary).toEqual({
      knockoutsByPlayer: { opponent: 3, self: 5 },
      prizesByPlayer: { opponent: 3, self: 6 },
      totalEntries: parsed.entries.length,
      turnCount: 9,
      winner: "self",
    });
  });

  it("returns a null winner for an unfinished game", () => {
    const parsed = Effect.runSync(
      parseGameLog(
        "Setup\ncdierkens chose tails for the opening coin flip.\ncdierkens decided to go first.\n",
        "cdierkens",
      ),
    );
    const summary = deriveGameSummary(parsed);
    expect(summary.winner).toBeNull();
    expect(summary.turnCount).toBe(0);
    expect(summary.knockoutsByPlayer).toEqual({ opponent: 0, self: 0 });
  });
});
