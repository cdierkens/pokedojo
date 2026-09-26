/**
 * Golden regression tests for `parseBattleLog`.
 *
 * Each fixture is parsed and compared against a checked-in JSON golden.
 * When a fixture legitimately changes shape (e.g. because a template
 * ships in a new client version), regenerate the goldens via:
 *
 *   pnpm --filter @pokedojo/logic exec vitest run --update src/game-log/__tests__/parse-battle-log.test.ts
 *
 * If a change is unexpected, the diff will show exactly which lines
 * changed and how — no more aggregate kind-counts hiding drift.
 */

import { Effect } from "effect";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { parseBattleLog } from "../parse-battle-log.js";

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

describe("parseBattleLog — golden regression", () => {
  it.each(CASES)("$fixture", ({ fixture, golden, localPlayerName }) => {
    const raw = readFileSync(join(FIXTURES, fixture), "utf8");
    const expected: unknown = JSON.parse(readFileSync(join(GOLDENS, golden), "utf8"));

    const actual = Effect.runSync(parseBattleLog(raw, { localPlayerName }));

    expect(actual).toEqual(expected);
  });

  it("throws UnmatchedBattleLogLineError with line number and text on an unknown line", () => {
    const badLog = "Setup\ncdierkens performed some unknown ritual.\n";
    const exit = Effect.runSyncExit(parseBattleLog(badLog, { localPlayerName: "cdierkens" }));
    expect(exit._tag).toBe("Failure");
    if (exit._tag === "Failure") {
      const error = exit.cause;
      const failure = JSON.stringify(error);
      expect(failure).toContain("UnmatchedBattleLogLineError");
      expect(failure).toContain('"lineNumber":2');
      expect(failure).toContain("some unknown ritual");
    }
  });
});

describe("parseBattleLog — locale option", () => {
  it("parses a German log with locale: 'de'", () => {
    const deLog = [
      "Vorbereitung",
      "Wonder_Squid hat den Münzwurf gewonnen.",
      "Wonder_Squid möchte als Erster dran sein.",
      "Wonder_Squid hat für die Starthand 7 Karten gezogen.",
      "Wonder_Squid hat Slowpoke auf die Bank gelegt.",
      "",
      "Zug von Wonder_Squid",
      "Wonder_Squid hat Slowpoke auf die Bank gelegt.",
    ].join("\n");

    const parsed = Effect.runSync(parseBattleLog(deLog, { locale: "de" }));
    expect(parsed.phases[0]?.battlePhase).toBe("Setup");
    expect(parsed.phases[1]?.battlePhase).toBe("Player");
    expect(parsed.phases[1]?.plainTextPhaseTitle).toBe("Zug von Wonder_Squid");
    expect(parsed.phases[1]?.mainEntries.length).toBe(1);
  });

  it("fails on an English line when forced to German", () => {
    const enLog = "Setup\nWonder_Squid drew 7 cards for the opening hand.\n";
    const exit = Effect.runSyncExit(parseBattleLog(enLog, { locale: "de" }));
    expect(exit._tag).toBe("Failure");
  });
});
