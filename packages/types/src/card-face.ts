import { Schema } from "effect";

/**
 * The display-oriented card face, identical to the CardSearchResult shape minus
 * query-only fields. Used to decode card JSON across the HTTP boundary (e.g.
 * the card detail resource route) into a typed value.
 */
const CardFaceAbilitySchema = Schema.Struct({
  effect: Schema.optional(Schema.String),
  name: Schema.optional(Schema.String),
  type: Schema.optional(Schema.String),
});

const CardFaceAttackSchema = Schema.Struct({
  cost: Schema.optional(Schema.Array(Schema.String)),
  damage: Schema.optional(Schema.String),
  effect: Schema.optional(Schema.String),
  name: Schema.optional(Schema.String),
});

const CardFaceStatSchema = Schema.Struct({
  type: Schema.optional(Schema.String),
  value: Schema.optional(Schema.String),
});

export const CardFaceSchema = Schema.Struct({
  abilities: Schema.NullOr(Schema.Array(CardFaceAbilitySchema)),
  attacks: Schema.NullOr(Schema.Array(CardFaceAttackSchema)),
  effect: Schema.NullOr(Schema.String),
  energyType: Schema.NullOr(Schema.String),
  evolveFrom: Schema.NullOr(Schema.String),
  hp: Schema.NullOr(Schema.Number),
  image: Schema.NullOr(Schema.String),
  localId: Schema.NullOr(Schema.String),
  name: Schema.String,
  rarity: Schema.NullOr(Schema.String),
  regulationMark: Schema.NullOr(Schema.String),
  resistances: Schema.NullOr(Schema.Array(CardFaceStatSchema)),
  retreat: Schema.NullOr(Schema.Number),
  setId: Schema.NullOr(Schema.String),
  setName: Schema.String,
  stage: Schema.NullOr(Schema.String),
  subtypes: Schema.NullOr(Schema.Array(Schema.String)),
  suffix: Schema.NullOr(Schema.String),
  trainerType: Schema.NullOr(Schema.String),
  types: Schema.NullOr(Schema.Array(Schema.String)),
  weaknesses: Schema.NullOr(Schema.Array(CardFaceStatSchema)),
});

export type CardFace = Schema.Schema.Type<typeof CardFaceSchema>;