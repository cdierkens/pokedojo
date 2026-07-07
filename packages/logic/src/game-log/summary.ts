/**
 * Derive a lightweight `GameSummary` from a parsed game log.
 *
 * Used by the workshop UI to render row-level metadata (winner, turn
 * count, prize/KO totals) without walking every entry at render time.
 */

import type { ParsedGameLog } from "./types.js";

export interface GameSummary {
  readonly knockoutsByPlayer: { opponent: number; self: number };
  readonly prizesByPlayer: { opponent: number; self: number };
  readonly totalEntries: number;
  readonly turnCount: number;
  readonly winner: "opponent" | "self" | null;
}

export function deriveGameSummary(log: ParsedGameLog): GameSummary {
  const prizes = { opponent: 0, self: 0 };
  const knockouts = { opponent: 0, self: 0 };
  let turnCount = 0;
  let winner: "opponent" | "self" | null = null;

  for (const entry of log.entries) {
    if (entry.turnNumber > turnCount) turnCount = entry.turnNumber;
    switch (entry.kind) {
      case "KNOCK_OUT": {
        // Player on the KO entry is the owner of the KO'd pokemon, so
        // the credit goes to the opposite side.
        const credit = entry.player === "self" ? "opponent" : "self";
        knockouts[credit] += 1;
        break;
      }
      case "LOSE": {
        winner = "opponent";
        break;
      }
      case "TAKE_PRIZE": {
        prizes[entry.player] += entry.meta.count;
        break;
      }
      case "WIN": {
        winner = "self";
        break;
      }
      default:
        break;
    }
  }

  return {
    knockoutsByPlayer: knockouts,
    prizesByPlayer: prizes,
    totalEntries: log.entries.length,
    turnCount,
    winner,
  };
}
