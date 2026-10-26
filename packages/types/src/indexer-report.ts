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

const IndexerReportBase = {
  classified: IndexerCountsSchema,
  durationMs: S.Number,
  embedded: IndexerCountsSchema,
  legalCount: S.Number,
  /** Legal cards with at least one entry below LOW_CONFIDENCE_THRESHOLD. */
  lowConfidence: S.Number,
  ranAt: S.String,
  /** Legal cards whose cached classification has zero function entries. */
  zeroEntryClassified: S.optional(S.Number).pipe(S.withDecodingDefault(() => 0)),
} as const;

/** Current writer shape. Do not make `ruleset` optional. */
export const IndexerReportSchema = S.Struct({
  ...IndexerReportBase,
  ruleset: S.String,
});

/** Pre-rename report shape; read-only compatibility. */
export const LegacyIndexerReportSchema = S.Struct({
  ...IndexerReportBase,
  format: S.String,
});

export type IndexerReport = S.Schema.Type<typeof IndexerReportSchema>;
export type LegacyIndexerReport = S.Schema.Type<typeof LegacyIndexerReportSchema>;

/**
 * Reader shape for `pnpm ops status`: current reports pass through, and old
 * `format` reports are normalized to `ruleset`. The writer still uses the
 * strict `IndexerReportSchema`.
 */
export const IndexerReportReadSchema = S.Union(
  IndexerReportSchema,
  LegacyIndexerReportSchema,
).pipe(
  S.transform(IndexerReportSchema, {
    decode: (report) => {
      if ("ruleset" in report) return report;
      const { format, ...rest } = report;
      return { ...rest, ruleset: format };
    },
    encode: (_encoded, report) => report,
    strict: true,
  }),
);
