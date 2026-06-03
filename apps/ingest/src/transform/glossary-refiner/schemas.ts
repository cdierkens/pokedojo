import { Schema } from "effect";

// ---------------------------------------------------------------------------
// Pass 1: Extraction schemas
// ---------------------------------------------------------------------------

export const GlossaryExtractedTermSchema = Schema.Struct({
  aliases: Schema.Array(Schema.String),
  category: Schema.Literal("mechanic", "card-verb", "format", "slang"),
  definition: Schema.String,
  term: Schema.String,
  usageContext: Schema.String,
});

export const GlossaryExtractionResponseSchema = Schema.Struct({
  terms: Schema.Array(GlossaryExtractedTermSchema),
});

export type GlossaryExtractedTerm = Schema.Schema.Type<typeof GlossaryExtractedTermSchema>;
export type GlossaryExtractionResponse = Schema.Schema.Type<typeof GlossaryExtractionResponseSchema>;

// ---------------------------------------------------------------------------
// Pass 2: Definition schemas
// ---------------------------------------------------------------------------

export const GlossaryDefinitionResponseSchema = Schema.Struct({
  definition: Schema.String,
  relatedTerms: Schema.Array(Schema.String),
});

export type GlossaryDefinitionResponse = Schema.Schema.Type<typeof GlossaryDefinitionResponseSchema>;
