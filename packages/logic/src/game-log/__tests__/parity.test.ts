/**
 * Parity guard: the npm adapter derives exactly what the pre-ADR-0014
 * internal parser derived.
 *
 * The expected `detected`/`summary` values below were recorded from the old
 * internal implementation (still on `main` at the time of writing) and are
 * byte-identical to what the adapter produces. They pin the *derived* values
 * — players, winner, per-side counts, entry and turn totals — not just "the
 * call returned Right", so a regression that swaps the detected players or
 * inverts the self/opponent counts fails here.
 *
 * `parse-battle-log.test.ts` covers the parsed-log *shape* against the
 * checked-in goldens; this file covers the two derivation stages that sit
 * on top of it, through the PokeDojo→npm→PokeDojo round-trip.
 */

import type { GameSummary } from "@pokedojo/types";

import { Effect, Either } from "effect";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import type { DetectedPlayers } from "../npm-adapter.js";

import { deriveGameSummary, detectPlayers, parseBattleLog } from "../npm-adapter.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const FIXTURES = join(HERE, "fixtures");
const GOLDENS = join(HERE, "goldens");

interface ExpectedCase {
  readonly detected: DetectedPlayers | { readonly _tag: "Left" };
  readonly fixture: string;
  readonly golden: string;
  readonly summary: GameSummary;
}

/** Recorded from the pre-ADR-0014 internal implementation. */
const CASES: readonly ExpectedCase[] = [
  {
    detected: { localPlayerName: "cdierkens", opponentName: "Wonder_Squid" },
    fixture: "slowking-vs-beedrill.log",
    golden: "slowking-vs-beedrill.json",
    summary: {
      firstKnockoutBy: "self",
      knockoutsByPlayer: { opponent: 3, self: 5 },
      prizesByPlayer: { opponent: 3, self: 6 },
      totalEntries: 243,
      turnCount: 9,
      winner: "self",
    },
  },
  {
    detected: { localPlayerName: "cdierkens", opponentName: "TSLAUJ" },
    fixture: "slowking-vs-froslass-mill.log",
    golden: "slowking-vs-froslass-mill.json",
    summary: {
      firstKnockoutBy: "opponent",
      knockoutsByPlayer: { opponent: 1, self: 6 },
      prizesByPlayer: { opponent: 1, self: 6 },
      totalEntries: 256,
      turnCount: 12,
      winner: "self",
    },
  },
  {
    detected: { localPlayerName: "cdierkens", opponentName: "Kingofslowbros" },
    fixture: "slowking-vs-greninja.log",
    golden: "slowking-vs-greninja.json",
    summary: {
      firstKnockoutBy: "opponent",
      knockoutsByPlayer: { opponent: 4, self: 3 },
      prizesByPlayer: { opponent: 6, self: 3 },
      totalEntries: 173,
      turnCount: 9,
      winner: "opponent",
    },
  },
  {
    detected: { localPlayerName: "cdierkens", opponentName: "Flyfrod" },
    fixture: "dipplin-vs-mega-excadrill.log",
    golden: "dipplin-vs-mega-excadrill.json",
    summary: {
      firstKnockoutBy: "opponent",
      knockoutsByPlayer: { opponent: 4, self: 2 },
      prizesByPlayer: { opponent: 4, self: 5 },
      totalEntries: 235,
      turnCount: 12,
      winner: "self",
    },
  },
];

describe("adapter derives what the internal parser derived", () => {
  it.each(CASES)("$fixture: parsed shape matches the golden", ({ fixture, golden }) => {
    const raw = readFileSync(join(FIXTURES, fixture), "utf8");
    const expected: unknown = JSON.parse(readFileSync(join(GOLDENS, golden), "utf8"));

    const parsed = Effect.runSync(parseBattleLog(raw, { localPlayerName: "cdierkens" }));

    expect(parsed).toEqual(expected);
  });

  it.each(CASES)("$fixture: detectPlayers matches the recorded pair", ({ detected, fixture }) => {
    const raw = readFileSync(join(FIXTURES, fixture), "utf8");
    const parsed = Effect.runSync(parseBattleLog(raw, { localPlayerName: "cdierkens" }));

    const actual = detectPlayers(parsed);

    if (Either.isRight(actual)) {
      expect(actual.right).toEqual(detected);
    } else {
      expect({ _tag: "Left" }).toEqual(detected);
    }
  });

  it.each(CASES)("$fixture: deriveGameSummary matches the recorded summary", ({ fixture, summary }) => {
    const raw = readFileSync(join(FIXTURES, fixture), "utf8");
    const parsed = Effect.runSync(parseBattleLog(raw, { localPlayerName: "cdierkens" }));

    expect(deriveGameSummary(parsed, { localPlayerName: "cdierkens" })).toEqual(summary);
  });
});
