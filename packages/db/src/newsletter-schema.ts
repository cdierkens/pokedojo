/**
 * Newsletter Edition schema — validates Firestore documents from the
 * newsletter pipeline sink.
 */
import * as S from "effect/Schema";

// --- Sub-schemas ---

const SourceSchema = S.Struct({
  label: S.String,
  title: S.optional(S.String),
  url: S.String,
});

const StorySchema = S.Struct({
  blurb: S.String,
  headline: S.String,
  sources: S.Array(SourceSchema),
});

const SectionSchema = S.Struct({
  category: S.String,
  emoji: S.String,
  stories: S.Array(StorySchema),
});

// --- Main schema ---

export const NewsletterEditionDocSchema = S.Struct({
  createdAt: S.optional(S.String),
  generatedAt: S.String,
  id: S.String,
  intro: S.String,
  sections: S.Array(SectionSchema),
  status: S.Literal("draft", "published"),
});

export type NewsletterEditionDoc = S.Schema.Type<typeof NewsletterEditionDocSchema>;

/**
 * Decode raw Firestore data into a NewsletterEditionDoc.
 * Ignores excess properties.
 */
export const decodeEditionDoc = S.decodeUnknownSync(NewsletterEditionDocSchema, { onExcessProperty: "ignore" });
