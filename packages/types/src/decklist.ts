import { Schema as S } from "effect";

/** A reference to a card using TCG Live format (e.g., "SSP 76"). */
export const CardReferenceSchema = S.Struct({
  collectorNumber: S.Number,
  setCode: S.String,
});

/** A single card line in a structured decklist. */
export const DecklistEntrySchema = S.Struct({
  count: S.Number,
  name: S.String,
  ref: CardReferenceSchema,
});

/** A decklist section (Pokémon, Trainer, or Energy). */
export const DecklistSectionSchema = S.Struct({
  entries: S.Array(DecklistEntrySchema),
  type: S.Literal("Pokémon", "Trainer", "Energy"),
});

/** A structured decklist — the stored source of truth for a deck's cards. */
export const DecklistSchema = S.Struct({
  sections: S.Array(DecklistSectionSchema),
});

export type CardReference = S.Schema.Type<typeof CardReferenceSchema>;
export type Decklist = S.Schema.Type<typeof DecklistSchema>;
export type DecklistEntry = S.Schema.Type<typeof DecklistEntrySchema>;
export type DecklistSection = S.Schema.Type<typeof DecklistSectionSchema>;
