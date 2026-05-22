import * as S from "effect/Schema";

export const TcgDexSetSummarySchema = S.Struct({
  id: S.String,
  logo: S.optional(S.String),
  name: S.String,
  symbol: S.optional(S.String),
});

export const TcgDexAttackSchema = S.Struct({
  cost: S.optional(S.Array(S.String)).pipe(S.withDecodingDefault(() => [])),
  damage: S.optional(S.Union(S.String, S.Number)).pipe(S.withDecodingDefault(() => "")),
  effect: S.optional(S.String).pipe(S.withDecodingDefault(() => "")),
  name: S.String,
});

export const TcgDexAbilitySchema = S.Struct({
  name: S.String,
  text: S.String,
  type: S.String,
});

export const TcgDexCardSchema = S.Struct({
  abilities: S.optional(S.Array(TcgDexAbilitySchema)).pipe(S.withDecodingDefault(() => [])),
  attacks: S.optional(S.Array(TcgDexAttackSchema)).pipe(S.withDecodingDefault(() => [])),
  category: S.String,
  hp: S.optional(S.Number),
  id: S.String,
  image: S.optional(S.String),
  legal: S.optional(S.Struct({
    expanded: S.Boolean,
    standard: S.Boolean,
  })),
  localId: S.String,
  name: S.String,
  rarity: S.optional(S.String),
  regulationMark: S.optional(S.String),
  set: TcgDexSetSummarySchema,
  stage: S.optional(S.String),
  types: S.optional(S.Array(S.String)).pipe(S.withDecodingDefault(() => [])),
});

/**
 * Domain model for PokeDojo Firestore.
 * Normalized from TCGdex.
 */
export const PokeDojoCardSchema = S.Struct({
  abilities: S.Array(S.Struct({
    name: S.String,
    text: S.String,
    type: S.String,
  })),
  attacks: S.Array(S.Struct({
    convertedEnergyCost: S.Number,
    cost: S.Array(S.String),
    damage: S.String,
    name: S.String,
    text: S.String,
  })),
  hp: S.optional(S.String),
  id: S.String,
  images: S.Struct({
    large: S.String,
    small: S.String,
  }),
  name: S.String,
  number: S.String,
  regulationMark: S.optional(S.String),
  rules: S.Array(S.String),
  set: S.Struct({
    id: S.String,
    name: S.String,
    series: S.optional(S.String),
  }),
  subtypes: S.Array(S.String), // stage in TCGdex
  supertype: S.String, // category in TCGdex
  types: S.Array(S.String),
  updatedAt: S.String,
});

export type PokeDojoCard = S.Schema.Type<typeof PokeDojoCardSchema>;
export type TcgDexCard = S.Schema.Type<typeof TcgDexCardSchema>;

// --- Pokedata.ovh Regional Schemas ---

export const PokedataDecklistCardSchema = S.Struct({
  count: S.Number,
  name: S.String,
  number: S.String,
  set: S.String,
});

export const PokedataDecklistSchema = S.Struct({
  energy: S.Array(PokedataDecklistCardSchema),
  pokemon: S.Array(PokedataDecklistCardSchema),
  trainer: S.Array(PokedataDecklistCardSchema),
});

export const PokedataRoundSchema = S.Struct({
  name: S.String,
  result: S.Union(S.Literal("W"), S.Literal("L"), S.Literal("T"), S.Null),
  table: S.Number,
});

export const PokedataRecordSchema = S.Struct({
  losses: S.Number,
  ties: S.Number,
  wins: S.Number,
});

export const PokedataStandingSchema = S.Struct({
  decklist: S.optional(S.Union(PokedataDecklistSchema, S.Null, S.Literal(""))),
  drop: S.Union(S.Number, S.Null),
  name: S.String,
  placing: S.Number,
  record: PokedataRecordSchema,
  resistances: S.optional(S.Struct({
    opp: S.Number,
    oppopp: S.Number,
    self: S.Number,
  })),
  rounds: S.Record({ key: S.String, value: PokedataRoundSchema }),
});

export const PokedataRegionalSchema = S.Array(PokedataStandingSchema);

export type PokedataStanding = S.Schema.Type<typeof PokedataStandingSchema>;
