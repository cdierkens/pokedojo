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

const ISO_DATE_TIME_PATTERN = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(Z|[+-]\d{2}:\d{2})$/;

export function isValidNewsletterIsoDateTime(value: string): boolean {
  const match = ISO_DATE_TIME_PATTERN.exec(value);
  if (match === null) return false;
  const [, year = "", month = "", day = "", hour = "", minute = "", second = "", zone = ""] = match;
  if (Number(hour) > 23 || Number(minute) > 59 || Number(second) > 59) return false;
  if (zone !== "Z") {
    const offsetHours = Number(zone.slice(1, 3));
    const offsetMinutes = Number(zone.slice(4, 6));
    if (offsetHours > 23 || offsetMinutes > 59) return false;
  }
  const datePart = `${year}-${month}-${day}`;
  const calendarDate = new Date(`${datePart}T00:00:00.000Z`);
  if (Number.isNaN(calendarDate.getTime()) || calendarDate.toISOString().slice(0, 10) !== datePart) {
    return false;
  }
  return !Number.isNaN(Date.parse(value));
}

export const NewsletterPublishedAtSchema = S.String.pipe(
  S.filter(isValidNewsletterIsoDateTime),
);

// --- Main schema ---

export const NewsletterEditionDocSchema = S.Struct({
  approvalNotifiedAt: S.optional(NewsletterPublishedAtSchema),
  createdAt: S.optional(S.String),
  generatedAt: S.String,
  id: S.String,
  intro: S.String,
  itemCount: S.optional(S.Number),
  publishedAt: S.optional(NewsletterPublishedAtSchema),
  runId: S.optional(S.String),
  sections: S.Array(SectionSchema),
  sentAt: S.optional(S.String),
  status: S.Literal("draft", "approved", "sending", "sent"),
});

export type NewsletterEditionDoc = S.Schema.Type<typeof NewsletterEditionDocSchema>;
