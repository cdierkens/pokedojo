import { Schema as S } from "effect";

/**
 * Immutable full decklist snapshot for a Workshop deck. Saves are append-only;
 * diffs are computed from snapshots at read time.
 */
export const DeckVersionSchema = S.Struct({
  changeNote: S.NullOr(S.String),
  createdAt: S.Number,
  deckId: S.String,
  decklistText: S.String,
  id: S.String,
});

export type DeckVersion = S.Schema.Type<typeof DeckVersionSchema>;
