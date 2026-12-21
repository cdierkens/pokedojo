import { Effect } from "effect";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";

import type { ArchetypeDetectionProfile } from "./detect-archetype.js";

import { buildSyncedLogPreview } from "./synced-log-preview.js";

// The real parser never fails on the side alone, so a test can make the side-fixed parse fail.
const sided = vi.hoisted(() => ({ fails: false }));

vi.mock("./npm-adapter.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./npm-adapter.js")>();
  return {
    ...actual,
    parseBattleLog: (raw: string, options: { readonly localPlayerName?: string } = {}) =>
      sided.fails && options.localPlayerName !== undefined
        ? Effect.fail(new actual.UnmatchedBattleLogLineError("side-fixed line", 3))
        : actual.parseBattleLog(raw, options),
  };
});

const HERE = dirname(fileURLToPath(import.meta.url));
const FIXTURES = join(HERE, "__tests__", "fixtures");

function load(name: string): string {
  return readFileSync(join(FIXTURES, name), "utf8");
}

const GRENINJA: ArchetypeDetectionProfile = {
  archetype: "Mega Greninja ex",
  coreCards: [],
  signatureCards: ["Mega Greninja ex"],
};

const AMBIGUOUS_LOG = `Setup
Izunzun chose tails for the opening coin flip.
cdierkens won the coin toss.
cdierkens decided to go first.
Izunzun drew 7 cards for the opening hand.
- 7 drawn cards.
cdierkens drew 7 cards for the opening hand.
- 7 drawn cards.
Izunzun played Munkidori to the Active Spot.
cdierkens played Applin to the Active Spot.

cdierkens's Turn
cdierkens drew a card.
cdierkens ended their turn.

Izunzun's Turn
Izunzun drew a card.
Izunzun ended their turn.
`;

const build = (rawLog: string, playerName: null | string, profiles: readonly ArchetypeDetectionProfile[] = []) =>
  Effect.runSync(buildSyncedLogPreview({ playerName, profiles, rawLog }));

describe("buildSyncedLogPreview", () => {
  it("trusts a playerName that appears in the log", () => {
    expect(build(load("slowking-vs-greninja.log"), "Kingofslowbros")).toEqual({
      parseError: null,
      preview: {
        localPlayerName: "Kingofslowbros",
        opponentArchetypeDetected: null,
        opponentName: "cdierkens",
        players: ["cdierkens", "Kingofslowbros"],
        winner: "local",
      },
    });
  });

  it("falls back to detection when playerName is not in the log", () => {
    expect(build(load("slowking-vs-greninja.log"), "SomeoneElse")).toEqual({
      parseError: null,
      preview: {
        localPlayerName: "cdierkens",
        opponentArchetypeDetected: null,
        opponentName: "Kingofslowbros",
        players: ["cdierkens", "Kingofslowbros"],
        winner: "opponent",
      },
    });
  });

  it("falls back to detection when no playerName was sent", () => {
    expect(build(load("dipplin-vs-mega-excadrill.log"), null).preview).toEqual({
      localPlayerName: "cdierkens",
      opponentArchetypeDetected: null,
      opponentName: "Flyfrod",
      players: ["cdierkens", "Flyfrod"],
      winner: "local",
    });
  });

  it("uses the detected opponent name when detection succeeds", () => {
    const withExtraName = load("slowking-vs-greninja.log").replace(
      "Kingofslowbros's Turn\n",
      "Kingofslowbros's Turn\nAlpha drew a card.\n",
    );
    const result = build(withExtraName, null);
    expect(result.preview?.players).toEqual(["Alpha", "cdierkens", "Kingofslowbros"]);
    expect(result.preview?.opponentName).toBe("Kingofslowbros");
  });

  it("detects the opponent archetype from the profiles once the side is known", () => {
    expect(build(load("slowking-vs-greninja.log"), "cdierkens", [GRENINJA]).preview?.opponentArchetypeDetected).toBe(
      "Mega Greninja ex",
    );
  });

  it("leaves the side unresolved when detection is ambiguous", () => {
    expect(build(AMBIGUOUS_LOG, null, [GRENINJA])).toEqual({
      parseError: null,
      preview: {
        localPlayerName: null,
        opponentArchetypeDetected: null,
        opponentName: null,
        players: ["cdierkens", "Izunzun"],
        winner: null,
      },
    });
  });

  it("returns no preview when the side-fixed parse fails, as assigning would", () => {
    sided.fails = true;
    const failed = build(load("slowking-vs-greninja.log"), "Kingofslowbros");
    const ambiguous = build(AMBIGUOUS_LOG, null);
    sided.fails = false;
    expect(failed).toEqual({ parseError: "line 3: side-fixed line", preview: null });
    expect(ambiguous.preview?.localPlayerName).toBeNull();
  });

  it("returns no preview and the failing line for an unparseable log", () => {
    expect(build("Setup\nthis is not a battle log line\n", "cdierkens")).toEqual({
      parseError: "line 2: this is not a battle log line",
      preview: null,
    });
  });
});
