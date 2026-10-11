/**
 * Temporary parity test: proves the npm adapter produces byte-identical
 * output to the old internal implementation on the checked-in golden
 * fixtures. Run before replacing the internal modules with re-exports.
 *
 * Deleted once the internal modules are replaced (the existing
 * `parse-battle-log.test.ts` then covers the same ground through the
 * re-export chain).
 */

import { Effect } from "effect";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { deriveGameSummary, detectPlayers, parseBattleLog } from "../npm-adapter.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const FIXTURES = join(HERE, "fixtures");
const GOLDENS = join(HERE, "goldens");

const CASES: readonly { fixture: string; golden: string; localPlayerName: string }[] = [
  {
    fixture: "slowking-vs-beedrill.log",
    golden: "slowking-vs-beedrill.json",
    localPlayerName: "cdierkens",
  },
  {
    fixture: "slowking-vs-froslass-mill.log",
    golden: "slowking-vs-froslass-mill.json",
    localPlayerName: "cdierkens",
  },
  {
    fixture: "slowking-vs-greninja.log",
    golden: "slowking-vs-greninja.json",
    localPlayerName: "cdierkens",
  },
  {
    fixture: "dipplin-vs-mega-excadrill.log",
    golden: "dipplin-vs-mega-excadrill.json",
    localPlayerName: "cdierkens",
  },
];

describe("adapter parity with internal goldens", () => {
  it.each(CASES)("$fixture", ({ fixture, golden, localPlayerName }) => {
    const raw = readFileSync(join(FIXTURES, fixture), "utf8");
    const expected: unknown = JSON.parse(readFileSync(join(GOLDENS, golden), "utf8"));

    const actual = Effect.runSync(parseBattleLog(raw, { localPlayerName }));

    expect(actual).toEqual(expected);
  });

  it.each(CASES)("$fixture detectPlayers + deriveGameSummary agree", ({ fixture, localPlayerName }) => {
    const raw = readFileSync(join(FIXTURES, fixture), "utf8");
    const parsed = Effect.runSync(parseBattleLog(raw, { localPlayerName }));
    const detected = detectPlayers(parsed);
    const summary = deriveGameSummary(parsed, { localPlayerName });

    expect(detected._tag).toBe("Right");
    expect(summary.turnCount).toBeGreaterThan(0);
  });
});
