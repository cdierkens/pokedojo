/**
 * Daily compaction of `raw_items`: deletes superseded versions so append-only
 * writes don't accumulate duplicates. One DML job per run.
 */
import { Effect, Schema } from "effect";

import type { RawItemsTable } from "./raw-items.js";

import { BigQueryClient } from "./client.js";
import { BigQueryDecodeError, BigQueryReadError, BigQueryWriteError } from "./errors.js";
import { compactRawItemsStatement, rawItemsDuplicateReportQuery } from "./raw-items.js";

export interface CompactionDeps {
  readonly now?: () => Date;
  /** Runs a DML statement; resolves to the affected row count. */
  readonly runDml: (sql: string) => Effect.Effect<number, BigQueryWriteError>;
  readonly runQuery: (query: {
    readonly params: Record<string, unknown>;
    readonly sql: string;
  }) => Effect.Effect<readonly unknown[], BigQueryReadError>;
}

export interface CompactionResult {
  readonly deletedRows: number;
  readonly distinctIdentities: number;
  /** Superseded rows still present: compaction did not do its job. */
  readonly duplicatesRemaining: number;
  /** Byte-identical versions no DELETE can separate; harmless to readers. */
  readonly exactTwinRows: number;
  readonly totalRows: number;
}

/**
 * Rows are stamped client-side before an append that can take minutes across
 * timeouts and retries, so one stamped just before the DELETE can commit after
 * its snapshot. The report ignores that window rather than flag it as a leftover.
 */
export const REPORT_SETTLE_MS = 10 * 60 * 1000;

const Count = Schema.Union(Schema.Number, Schema.NumberFromString);
const ReportRows = Schema.Tuple(Schema.Struct({ distinct_identities: Count, superseded_rows: Count, total_rows: Count }));
const decodeReport = Schema.decodeUnknown(ReportRows, { onExcessProperty: "ignore" });

export const compactRawItems = (
  table: RawItemsTable,
  deps: CompactionDeps,
): Effect.Effect<CompactionResult, BigQueryDecodeError | BigQueryReadError | BigQueryWriteError> =>
  Effect.gen(function* () {
    const startedAt = (deps.now ?? (() => new Date()))();
    const deletedRows = yield* deps.runDml(compactRawItemsStatement(table));
    const asOf = new Date(startedAt.getTime() - REPORT_SETTLE_MS);
    const rows = yield* deps.runQuery(rawItemsDuplicateReportQuery(table, { asOf }));
    const [report] = yield* decodeReport(rows).pipe(
      Effect.mapError((e) => new BigQueryDecodeError({ message: `Bad duplicate report: ${e.message}`, row: rows })),
    );
    const result: CompactionResult = {
      deletedRows,
      distinctIdentities: report.distinct_identities,
      duplicatesRemaining: report.superseded_rows,
      exactTwinRows: report.total_rows - report.distinct_identities - report.superseded_rows,
      totalRows: report.total_rows,
    };
    const annotations = {
      deleted_rows: result.deletedRows,
      duplicates_remaining: result.duplicatesRemaining,
      exact_twin_rows: result.exactTwinRows,
      total_rows: result.totalRows,
    };
    if (result.exactTwinRows > 0) {
      yield* Effect.logWarning("Compaction found exact-twin rows").pipe(Effect.annotateLogs(annotations));
    }
    // The absence alert keys on "Compaction complete"; leftovers must not emit it.
    if (result.duplicatesRemaining === 0) {
      yield* Effect.logInfo("Compaction complete").pipe(Effect.annotateLogs(annotations));
    } else {
      yield* Effect.logError("Compaction left duplicates").pipe(Effect.annotateLogs(annotations));
    }
    return result;
  });

const DmlJobMetadata = Schema.Struct({
  statistics: Schema.Struct({
    query: Schema.Struct({ numDmlAffectedRows: Schema.optional(Count) }),
  }),
});
const decodeDmlMetadata = Schema.decodeUnknown(DmlJobMetadata, { onExcessProperty: "ignore" });

export const liveCompactionDeps = (client: BigQueryClient): CompactionDeps => ({
  runDml: (sql) =>
    Effect.tryPromise({
      catch: (e) => new BigQueryWriteError({ message: `Compaction DML failed: ${String(e)}` }),
      try: async () => {
        const [job] = await client.instance.createQueryJob({ query: sql });
        await job.getQueryResults();
        const [metadata] = await job.getMetadata();
        return metadata;
      },
    }).pipe(
      Effect.flatMap((metadata) =>
        decodeDmlMetadata(metadata).pipe(
          Effect.mapError((e) => new BigQueryWriteError({ message: `Unreadable DML job metadata: ${e.message}` })),
        ),
      ),
      Effect.map((m) => m.statistics.query.numDmlAffectedRows ?? 0),
    ),
  runQuery: ({ params, sql }) =>
    Effect.tryPromise({
      catch: (e) => new BigQueryReadError({ message: `Duplicate report failed: ${String(e)}` }),
      try: async () => {
        const [rows] = await client.instance.query({ params, query: sql });
        return rows;
      },
    }),
});

/** Compact the table configured on `BigQueryClient`. */
export const compactConfiguredRawItems = Effect.flatMap(BigQueryClient, (client) =>
  compactRawItems(client, liveCompactionDeps(client)),
);
