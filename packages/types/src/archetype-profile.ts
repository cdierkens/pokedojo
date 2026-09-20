import { Schema } from "effect";

export const CoreCardSchema = Schema.Struct({
  avgCopies: Schema.Number,
  category: Schema.Literal("energy", "pokemon", "trainer"),
  name: Schema.String,
  weightedInclusion: Schema.Number,
});

export const VariableCardSchema = Schema.Struct({
  avgCopies: Schema.Number,
  inclusion: Schema.Number,
  name: Schema.String,
});

export const ArchetypeProfileSchema = Schema.Struct({
  archetype: Schema.String,
  coreCards: Schema.Array(CoreCardSchema),
  formatWindow: Schema.String,
  lastUpdated: Schema.String,
  parentArchetype: Schema.optionalWith(Schema.String, { default: () => "" }),
  sampleSize: Schema.optional(Schema.Number),
  signatureCards: Schema.Array(Schema.String),
  tierBreakdown: Schema.optional(Schema.Record({ key: Schema.String, value: Schema.Number })),
  totalWeightedLists: Schema.Number,
  variableCards: Schema.Array(VariableCardSchema),
  variantName: Schema.optionalWith(Schema.String, { default: () => "" }),
});

export type ArchetypeProfile = Schema.Schema.Type<typeof ArchetypeProfileSchema>;
export type CoreCard = Schema.Schema.Type<typeof CoreCardSchema>;
export type VariableCard = Schema.Schema.Type<typeof VariableCardSchema>;
