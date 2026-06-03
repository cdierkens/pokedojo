import { Schema as S } from "effect";

export const GlossaryCategoryLiteral = S.Literal("mechanic", "card-verb", "format", "slang");

export const GlossaryConfidenceLiteral = S.Literal("extracted", "draft", "verified", "curated");

export const GlossarySourceRefSchema = S.Struct({
  contentType: S.String,
  excerpt: S.optional(S.String),
  retrievedAt: S.String,
  source: S.String,
  url: S.optional(S.String),
});

export const GlossaryDocSchema = S.Struct({
  // Identity
  aliases: S.Array(S.String),
  categories: S.Array(GlossaryCategoryLiteral),
  // Lifecycle (human-canonical)
  confidence: GlossaryConfidenceLiteral,
  // Content routing
  contentMode: S.Literal("plain", "mdxOverlay"),
  createdAt: S.String,
  definedBy: S.optional(S.Literal("official", "community", "llm", "human")),

  definition: S.String,
  discipline: S.optional(
    S.Literal("Game State", "Strategy", "Advanced Logic", "Resource Management"),
  ),
  // Pipeline-writable (automated)
  frequency: S.Number,

  id: S.String,
  lastRefinedAt: S.String,

  name: S.String,
  related: S.Array(S.String),
  // Review
  reviewStatus: S.optional(S.Literal("pending", "approved", "rejected")),
  sourceRefs: S.Array(GlossarySourceRefSchema),
  suggestedAliases: S.optional(S.Array(S.String)),
  usageContexts: S.Array(S.String),

  weight: S.Number,
});

export type GlossaryCategory = S.Schema.Type<typeof GlossaryCategoryLiteral>;
export type GlossaryConfidence = S.Schema.Type<typeof GlossaryConfidenceLiteral>;
export type GlossaryDoc = S.Schema.Type<typeof GlossaryDocSchema>;
export type GlossarySourceRef = S.Schema.Type<typeof GlossarySourceRefSchema>;
