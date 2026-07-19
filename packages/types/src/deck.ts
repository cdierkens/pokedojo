import { Schema as S } from "effect";

/**
 * A saved Workshop deck identity. Decklist text lives on immutable
 * `DeckVersion` snapshots; this record tracks metadata and the active version.
 */
export const DeckFormatSchema = S.Literal("standard", "expanded", "unlimited");

export const DeckSchema = S.Struct({
  archetype: S.NullOr(S.String),
  createdAt: S.Number,
  currentVersionId: S.String,
  format: DeckFormatSchema,
  id: S.String,
  name: S.String,
  notes: S.String,
  parentDeckId: S.NullOr(S.String),
  updatedAt: S.Number,
});

export type Deck = S.Schema.Type<typeof DeckSchema>;
export type DeckFormat = S.Schema.Type<typeof DeckFormatSchema>;
