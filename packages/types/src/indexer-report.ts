/**
 * Report written by the card-function indexer to `indexer_reports/{ruleset}`
 * and read by `pnpm ops status`. Shared so writer and reader cannot drift.
 */
import * as S from "effect/Schema";

export const IndexerCountsSchema = S.Struct({
  added: S.Number,
  /** Count already present, scoped to the ruleset's legal pool. */
  before: S.Number,
  failed: S.Array(S.String),
});

export type IndexerCounts = S.Schema.Type<typeof IndexerCountsSchema>;

export const IndexerReportSchema = S.Struct({
  classified: IndexerCountsSchema,
  durationMs: S.Number,
  embedded: IndexerCountsSchema,
  legalCount: S.Number,
  /** Legal cards with at least one entry below LOW_CONFIDENCE_THRESHOLD. */
  lowConfidence: S.Number,
  ranAt: S.String,
  ruleset: S.String,
  /** Legal cards whose cached classification has zero function entries. */
  zeroEntryClassified: S.optional(S.Number).pipe(S.withDecodingDefault(() => 0)),
});

export type IndexerReport = S.Schema.Type<typeof IndexerReportSchema>;
