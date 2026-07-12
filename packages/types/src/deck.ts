import { Schema as S } from "effect";

/**
 * A saved deck in the workshop. Local-first (IndexedDB); no server
 * roundtrip. `decklistText` is the raw pasted PTCG Live export used
 * as the source of truth for parsing and audit.
 */

export const DeckSchema = S.Struct({
  createdAt: S.Number,
  decklistText: S.String,
  id: S.String,
  name: S.String,
  notes: S.String,
  updatedAt: S.Number,
});

export type Deck = S.Schema.Type<typeof DeckSchema>;
