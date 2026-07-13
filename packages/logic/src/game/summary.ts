import type { GameIR, GameSummary } from "@pokedojo/types";

/**
 * Derive a lightweight `GameSummary` from a parsed Game IR.
 *
 * Used by the workshop UI to render row-level metadata (winner, turn
 * count, prize/KO totals, parser coverage) without walking every move
 * at render time.
 *
 * Replaces the old regex-parser-based summary from
 * `packages/logic/src/game-log/summary.ts` (deleted alongside this
 * module landing).
 */
export function deriveGameSummary(game: GameIR.Game): GameSummary {
  const prizes = { opponent: 0, self: 0 };
  const knockouts = { opponent: 0, self: 0 };
  let totalMoves = 0;

  for (const turn of game.turns) {
    for (const move of turn.moves) {
      totalMoves += 1;
      if (move.type === "action" && move.kind === "TAKE_PRIZE") {
        prizes[move.actor] += 1;
      }
      if (move.type === "event" && move.kind === "KNOCK_OUT") {
        // Actor on KNOCK_OUT is the owner of the KO'd pokemon; credit
        // goes to the opposite side.
        const credit = move.actor === "self" ? "opponent" : "self";
        knockouts[credit] += 1;
      }
    }
  }

  return {
    coverage: game.coverage.ratio,
    knockoutsByPlayer: knockouts,
    prizesByPlayer: prizes,
    totalEntries: totalMoves,
    turnCount: game.turns.length,
    winner: game.outcome.winner,
  };
}
