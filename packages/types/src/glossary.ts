import { Schema as S } from "effect";

export const SourceRefSchema = S.Struct({
  source: S.String,
  url: S.String,
  retrievedAt: S.String,
});

export type SourceRef = S.Schema.Type<typeof SourceRefSchema>;

export const GlossaryTermSchema = S.Struct({
  id: S.String,
  name: S.String,
  category: S.String,
  aliases: S.Array(S.String),
  related: S.Array(S.String),
  definition: S.String,
  frequency: S.Number.pipe(S.nonNegative(), S.int()),
  sourceRefs: S.Array(SourceRefSchema),
  examples: S.Array(S.String),
  weight: S.Number.pipe(S.between(0, 1)),
});

export type GlossaryTerm = S.Schema.Type<typeof GlossaryTermSchema>;
