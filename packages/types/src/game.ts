import { Schema as S } from "effect";

import { GameSummarySchema } from "./game-summary.js";

/**
 * A saved game log attached to a deck. `rawLog` is the pasted PTCG
 * Live text so we can re-parse deterministically if the parser
 * improves. `summary` is derived at save time as a fast rendering
 * shortcut.
 */

export const GameSchema = S.Struct({
  createdAt: S.Number,
  deckId: S.String,
  deckVersionId: S.String,
  id: S.String,
  localPlayerName: S.optionalWith(S.NullOr(S.String), { default: () => null }),
  opponentArchetype: S.optionalWith(S.NullOr(S.String), { default: () => null }),
  opponentArchetypeDetected: S.optionalWith(S.NullOr(S.String), { default: () => null }),
  opponentName: S.String,
  rawLog: S.String,
  summary: GameSummarySchema,
});

export type Game = S.Schema.Type<typeof GameSchema>;
