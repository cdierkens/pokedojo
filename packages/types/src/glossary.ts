import { Schema as S } from "effect";

export const SourceRefSchema = S.Struct({
  retrievedAt: S.String,
  source: S.String,
  url: S.String,
});

export type SourceRef = S.Schema.Type<typeof SourceRefSchema>;

export const GlossaryTermSchema = S.Struct({
  aliases: S.Array(S.String),
  category: S.String,
  definition: S.String,
  examples: S.Array(S.String),
  frequency: S.Number.pipe(S.nonNegative(), S.int()),
  id: S.String,
  name: S.String,
  related: S.Array(S.String),
  sourceRefs: S.Array(SourceRefSchema),
  weight: S.Number.pipe(S.between(0, 1)),
});

export type GlossaryTerm = S.Schema.Type<typeof GlossaryTermSchema>;
