import { Schema } from "effect";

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
