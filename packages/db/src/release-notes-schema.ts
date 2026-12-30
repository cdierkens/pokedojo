import * as S from "effect/Schema";

import { IsoDateTimeSchema } from "./iso-date-time.js";

export const ReleaseNoteStatusSchema = S.Literal("draft", "published");
export const ReleaseNoteRangeSchema = S.Struct({ from: S.String, to: S.String });
export const ReleaseNoteDateSchema = IsoDateTimeSchema;
export const ReleaseNoteDocSchema = S.Struct({
  generatedAt: ReleaseNoteDateSchema,
  id: S.String,
  notes: S.Array(S.String),
  publishedAt: S.optional(ReleaseNoteDateSchema),
  range: ReleaseNoteRangeSchema,
  status: ReleaseNoteStatusSchema,
});
export type ReleaseNoteDoc = S.Schema.Type<typeof ReleaseNoteDocSchema>;
