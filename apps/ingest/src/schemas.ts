import * as S from "effect/Schema";

export const TcgDexSetSummarySchema = S.Struct({
  id: S.String,
  name: S.String,
  logo: S.optional(S.String),
  symbol: S.optional(S.String),
});

export const TcgDexAttackSchema = S.Struct({
  name: S.String,
  cost: S.optional(S.Array(S.String)).pipe(S.withDecodingDefault(() => [])),
  damage: S.optional(S.Union(S.String, S.Number)).pipe(S.withDecodingDefault(() => "")),
  effect: S.optional(S.String).pipe(S.withDecodingDefault(() => "")),
});

export const TcgDexAbilitySchema = S.Struct({
  name: S.String,
  text: S.String,
  type: S.String,
});

export const TcgDexCardSchema = S.Struct({
  id: S.String,
  name: S.String,
  category: S.String,
  localId: S.String,
  image: S.optional(S.String),
  rarity: S.optional(S.String),
  regulationMark: S.optional(S.String),
  hp: S.optional(S.Number),
  types: S.optional(S.Array(S.String)).pipe(S.withDecodingDefault(() => [])),
  stage: S.optional(S.String),
  attacks: S.optional(S.Array(TcgDexAttackSchema)).pipe(S.withDecodingDefault(() => [])),
  abilities: S.optional(S.Array(TcgDexAbilitySchema)).pipe(S.withDecodingDefault(() => [])),
  set: TcgDexSetSummarySchema,
  legal: S.optional(S.Struct({
    standard: S.Boolean,
    expanded: S.Boolean,
  })),
});

/**
 * Domain model for PokeDojo Firestore.
 * Normalized from TCGdex.
 */
export const PokeDojoCardSchema = S.Struct({
  id: S.String,
  name: S.String,
  supertype: S.String, // category in TCGdex
  subtypes: S.Array(S.String), // stage in TCGdex
  hp: S.optional(S.String),
  types: S.Array(S.String),
  rules: S.Array(S.String),
  attacks: S.Array(S.Struct({
    name: S.String,
    cost: S.Array(S.String),
    convertedEnergyCost: S.Number,
    damage: S.String,
    text: S.String,
  })),
  abilities: S.Array(S.Struct({
    name: S.String,
    text: S.String,
    type: S.String,
  })),
  regulationMark: S.optional(S.String),
  images: S.Struct({
    small: S.String,
    large: S.String,
  }),
  set: S.Struct({
    id: S.String,
    name: S.String,
    series: S.optional(S.String),
  }),
  number: S.String,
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
  pokemon: S.Array(PokedataDecklistCardSchema),
  trainer: S.Array(PokedataDecklistCardSchema),
  energy: S.Array(PokedataDecklistCardSchema),
});

export const PokedataRoundSchema = S.Struct({
  name: S.String,
  result: S.Union(S.Literal("W"), S.Literal("L"), S.Literal("T"), S.Null),
  table: S.Number,
});

export const PokedataRecordSchema = S.Struct({
  wins: S.Number,
  losses: S.Number,
  ties: S.Number,
});

export const PokedataStandingSchema = S.Struct({
  name: S.String,
  placing: S.Number,
  record: PokedataRecordSchema,
  resistances: S.optional(S.Struct({
    self: S.Number,
    opp: S.Number,
    oppopp: S.Number,
  })),
  decklist: S.optional(S.Union(PokedataDecklistSchema, S.Null, S.Literal(""))),
  drop: S.Union(S.Number, S.Null),
  rounds: S.Record({ key: S.String, value: PokedataRoundSchema }),
});

export const PokedataRegionalSchema = S.Array(PokedataStandingSchema);

export type PokedataStanding = S.Schema.Type<typeof PokedataStandingSchema>;
