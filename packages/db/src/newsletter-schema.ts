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

const HighlightSchema = S.Struct({
  reason: S.String,
  url: S.String,
});

const StorySchema = S.Struct({
  blurb: S.String,
  headline: S.String,
  highlights: S.optional(S.Array(HighlightSchema)),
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
  itemCount: S.optional(S.Number),
  runId: S.optional(S.String),
  sections: S.Array(SectionSchema),
  sentAt: S.optional(S.String),
  status: S.Literal("draft", "approved", "sending", "sent"),
});

export type NewsletterEditionDoc = S.Schema.Type<typeof NewsletterEditionDocSchema>;

/**
 * Decode raw Firestore data into a NewsletterEditionDoc.
 * Ignores excess properties.
 */
export const decodeEditionDoc = S.decodeUnknownSync(NewsletterEditionDocSchema, { onExcessProperty: "ignore" });
