import { Schema as S } from "effect";

import { GameSummarySchema } from "./game-summary.js";

/**
 * A saved game log attached to a deck. `rawLog` is the pasted PTCG
 * Live text so we can re-parse deterministically if the parser
 * improves. `summary` is derived at save time as a fast rendering
 * shortcut.
 *
 * NOTE: this is the *stored* record. The parsed in-memory IR is
 * `Game` from `./game/game.js` — different shape, different concern.
 */

export const SavedGameSchema = S.Struct({
  createdAt: S.Number,
  deckId: S.String,
  id: S.String,
  opponentName: S.String,
  rawLog: S.String,
  summary: GameSummarySchema,
});

export type SavedGame = S.Schema.Type<typeof SavedGameSchema>;
