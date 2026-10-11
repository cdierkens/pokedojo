import { Effect, Either } from "effect";
import { describe, expect, it } from "vitest";

import { analyzeBattleLog, deriveGameSummary, detectPlayers, parseBattleLog } from "../npm-adapter.js";

/**
 * Minimal English battle log covering all four phase kinds plus the
 * opening-hand reveal that detectPlayers uses to resolve the local player.
 * Names follow the npm package's fixture convention (TestPlayer/TestOpponent).
 */
const RAW_LOG = [
  "Setup",
  "TestPlayer drew 7 cards for the opening hand.",
  "- 7 drawn cards.",
  "   • Ultra Ball, Charizard ex, Froslass",
  "",
  "TestPlayer's Turn",
  "TestPlayer played Charizard ex to the Active Spot.",
  "TestPlayer took 1 Prize cards.",
  "",
  "Pokémon Checkup",
  "",
  "TestOpponent's Turn",
  "TestOpponent played Froslass to the Active Spot.",
  "TestOpponent took 1 Prize cards.",
  "",
  "TestPlayer's Turn",
  "TestPlayer's Charizard ex was Knocked Out!",
  "TestOpponent took 1 Prize cards.",
  "",
  "Time Up. TestOpponent wins.",
  "",
].join("\n");

describe("npm-adapter", () => {
  describe("parseBattleLog", () => {
    it("maps all four phase kinds", () => {
      const result = Effect.runSync(parseBattleLog(RAW_LOG, { localPlayerName: "TestPlayer" }));
      const phases = result.phases;

      expect(phases[0]?.battlePhase).toBe("Setup");
      expect(phases[1]?.battlePhase).toBe("Player");
      expect(phases[2]?.battlePhase).toBe("Checkup");
      expect(phases[3]?.battlePhase).toBe("Opponent");
      expect(phases[4]?.battlePhase).toBe("Player");
    });

    it("preserves displayTurnNumber, mainEntries, and plainTextPhaseTitle", () => {
      const result = Effect.runSync(parseBattleLog(RAW_LOG, { localPlayerName: "TestPlayer" }));
      const playerTurn = result.phases[1];

      expect(playerTurn?.displayTurnNumber).toBe(1);
      expect(playerTurn?.plainTextPhaseTitle).toBe("TestPlayer's Turn");
      expect(playerTurn?.mainEntries).toHaveLength(2);
    });

    it("translates localPlayerName to playerName", () => {
      const result = Effect.runSync(parseBattleLog(RAW_LOG, { localPlayerName: "TestPlayer" }));

      for (const phase of result.phases) {
        if (phase.battlePhase === "Player") {
          expect(phase.plainTextPhaseTitle).toContain("TestPlayer");
        }
      }
    });

    it("fails with UnmatchedBattleLogLineError on an unmatched line", () => {
      const raw = "Setup\n\nThis line matches no template.\n";
      const result = Effect.runSync(Effect.either(parseBattleLog(raw)));

      expect(Either.isLeft(result)).toBe(true);
      if (Either.isLeft(result)) {
        expect(result.left._tag).toBe("UnmatchedBattleLogLineError");
      }
    });

    it("preserves templateKey and groups on every entry", () => {
      const result = Effect.runSync(parseBattleLog(RAW_LOG, { localPlayerName: "TestPlayer" }));

      for (const phase of result.phases) {
        for (const main of phase.mainEntries) {
          expect(main.event.templateKey).toMatch(/^blog_loc_/);
          expect(main.event.raw).toBeTruthy();
        }
      }
    });
  });

  describe("detectPlayers", () => {
    it("resolves local and opponent names from the opening-hand reveal", () => {
      const parsed = Effect.runSync(parseBattleLog(RAW_LOG, { localPlayerName: "TestPlayer" }));
      const result = detectPlayers(parsed);

      expect(Either.isRight(result)).toBe(true);
      if (Either.isRight(result)) {
        expect(result.right.localPlayerName).toBe("TestPlayer");
        expect(result.right.opponentName).toBe("TestOpponent");
      }
    });

    it("fails with ambiguous when there is no opening-hand reveal", () => {
      const raw = [
        "Setup",
        "",
        "TestPlayer's Turn",
        "TestPlayer played Charizard ex to the Active Spot.",
        "",
        "TestOpponent's Turn",
        "TestOpponent played Froslass to the Active Spot.",
        "",
      ].join("\n");

      const parsed = Effect.runSync(parseBattleLog(raw));
      const result = detectPlayers(parsed);

      expect(Either.isLeft(result)).toBe(true);
      if (Either.isLeft(result)) {
        expect(result.left._tag).toBe("PlayerDetectionError");
        expect(result.left.reason).toBe("ambiguous");
      }
    });
  });

  describe("deriveGameSummary", () => {
    it("produces a GameSummary with correct turn and winner", () => {
      const parsed = Effect.runSync(parseBattleLog(RAW_LOG, { localPlayerName: "TestPlayer" }));
      const summary = deriveGameSummary(parsed, { localPlayerName: "TestPlayer" });

      expect(summary.winner).toBe("opponent");
      expect(summary.turnCount).toBeGreaterThan(0);
      expect(summary.totalEntries).toBeGreaterThan(0);
      expect(summary.firstKnockoutBy).not.toBeNull();
    });
  });

  describe("analyzeBattleLog", () => {
    it("returns a complete BattleLogAnalysis", () => {
      const result = Effect.runSync(analyzeBattleLog(RAW_LOG, { playerName: "TestPlayer" }));

      expect(result.playerName).toBe("TestPlayer");
      expect(result.opponentName).toBe("TestOpponent");
      expect(result.locale).toBe("en");
      expect(result.archetype).toBeNull();
      expect(result.summary).toBeDefined();
    });

    it("agrees with the composed path (parseBattleLog → detectPlayers → deriveGameSummary)", () => {
      const analyzed = Effect.runSync(analyzeBattleLog(RAW_LOG, { playerName: "TestPlayer" }));

      const parsed = Effect.runSync(parseBattleLog(RAW_LOG, { localPlayerName: "TestPlayer" }));
      const players = detectPlayers(parsed);
      const summary = deriveGameSummary(parsed, { localPlayerName: "TestPlayer" });

      expect(analyzed.playerName).toBe("TestPlayer");
      if (Either.isRight(players)) {
        expect(analyzed.opponentName).toBe(players.right.opponentName);
      }
      expect(analyzed.summary.winner).toBe(summary.winner);
      expect(analyzed.summary.turnCount).toBe(summary.turnCount);
    });
  });

  describe("edge cases", () => {
    it("handles empty input", () => {
      const result = Effect.runSync(parseBattleLog(""));
      expect(result.phases).toEqual([]);
    });

    it("handles whitespace-only input", () => {
      const result = Effect.runSync(parseBattleLog("   \n\n   \n"));
      expect(result.phases).toEqual([]);
    });
  });
});
