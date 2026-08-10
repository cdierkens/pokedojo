import { Schema as S } from "effect";

/**
 * Compact summary of a parsed PTCG Live game log, suitable for
 * rendering in game-list rows without walking every entry.
 *
 * Winner is expressed from the perspective of `self` (the deck's owner):
 * "self" | "opponent" | null (unfinished).
 */

const PlayerCounts = S.Struct({
  opponent: S.Number,
  self: S.Number,
});

export const GameSummarySchema = S.Struct({
  firstKnockoutBy: S.optionalWith(S.NullOr(S.Literal("opponent", "self")), { default: () => null }),
  knockoutsByPlayer: PlayerCounts,
  prizesByPlayer: PlayerCounts,
  totalEntries: S.Number,
  turnCount: S.Number,
  winner: S.NullOr(S.Literal("opponent", "self")),
});

export type GameSummary = S.Schema.Type<typeof GameSummarySchema>;
