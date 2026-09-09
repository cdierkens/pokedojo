import { Schema as S } from "effect";

import { DecklistSchema } from "./decklist.js";

/**
 * Immutable full decklist snapshot for a Workshop deck. Saves are append-only;
 * diffs are computed from snapshots at read time. The structured `decklist` is
 * the source of truth; the raw TCG Live text is derived via
 * `serializeDecklist` (packages/logic).
 */
export const DeckVersionSchema = S.Struct({
  changeNote: S.NullOr(S.String),
  createdAt: S.Number,
  deckId: S.String,
  decklist: DecklistSchema,
  id: S.String,
});

export type DeckVersion = S.Schema.Type<typeof DeckVersionSchema>;
