/**
 * BigQueryIngest — writes enriched items to the raw_items table via streaming inserts.
 */
import type { Duration } from "effect";

import { Context, Effect, Layer, Schedule } from "effect";
import { createHash } from "node:crypto";

import type { RawItemRow } from "./schema.js";

import { BigQueryClient } from "./client.js";
import { BigQueryAuthError, BigQueryWriteError } from "./errors.js";
import {
  chunkRowsForMerge,
  dedupeRowsByMergeKey,
  MAX_MERGE_STATEMENT_BYTES,
  isConcurrencyError as sharedIsConcurrencyError,
} from "./merge-batch.js";
import { sqlString } from "./sql-string.js";

// --- Retry policy for BQ concurrency errors ---

/**
 * Both BigQuery contention errors are retryable: the serialization race and the
 * concurrent-DML ceiling of 20 in-flight statements. Batching raised the write
 * rate, so the latter now shows up in production.
 */
const isConcurrencyError = (err: BigQueryAuthError | BigQueryWriteError): boolean =>
  sharedIsConcurrencyError(err);

/** Attempts allowed for a MERGE that lost a BigQuery contention race. */
export const BQ_MERGE_MAX_ATTEMPTS = 6;

/**
 * Backoff for a lost DML race on `raw_items`.
 *
 * Batching the MERGE (ADR 0010) made writes larger and faster, so concurrent DML
 * pressure rose and two distinct BigQuery errors now appear in production:
 *
 * 1. "Could not serialize access ... due to concurrent update" — the classic
 *    write-write race. Observed once in a tcgdex run of 20,772 rows across 416
 *    batched MERGEs.
 * 2. "Too many DML statements outstanding ... limit is 20" — the concurrent-DML
 *    ceiling. Observed in `twitter`. Note this is a DIFFERENT limit, so raising
 *    the attempt budget alone does not fix it; `isConcurrencyError` must also
 *    match it.
 *
 * Attempts go to 6, and jitter matters as much as the count: writers that
 * collide on the same table must not retry in lockstep or they simply collide
 * again. `Schedule.jittered` randomises each delay within its own range.
 */
export const bqMergeRetrySchedule = (base: Duration.DurationInput = "500 millis") =>
  Schedule.intersect(
    Schedule.recurs(BQ_MERGE_MAX_ATTEMPTS - 1),
    Schedule.jittered(Schedule.exponential(base)),
  );

const BQ_RETRY_SCHEDULE = bqMergeRetrySchedule();

/**
 * Upsert identity for `raw_items`.
 *
 * Row identity is `(source_item_id, source, content_type)` and must stay stable
 * across runs. `run_id` and `ingested_at` record provenance per observation but
 * are deliberately NOT part of identity — see docs/adr/0010-bigquery-upsert-write-path.md
 */
export const MERGE_KEYS = ["source_item_id", "source", "content_type"] as const;

// --- Service interface ---

export interface BigQueryIngest {
  /** Streaming insert with insertId-based dedup. Sub-second writes. */
  readonly loadItems: (
    items: readonly RawItemRow[],
    runId: string,
  ) => Effect.Effect<LoadResult, BigQueryAuthError | BigQueryWriteError>;

  readonly mergeItems: (
    items: readonly RawItemRow[],
    mergeKeys: readonly string[],
  ) => Effect.Effect<MergeResult, BigQueryAuthError | BigQueryWriteError>;
}

export interface LoadResult {
  readonly insertedCount: number;
  readonly skippedCount: number;
}

export interface MergeResult {
  readonly insertedCount: number;
  readonly mergedCount: number;
  readonly updatedCount: number;
}

export const BigQueryIngest = Context.GenericTag<BigQueryIngest>(
  "@pokedojo/BigQueryIngest",
);

/**
 * Wrap a BigQueryIngest to automatically inject `sourceDisplayName` into
 * every row's metadata. Makes BQ rows self-describing for downstream consumers.
 */
export function withDisplayName(
  ingest: BigQueryIngest,
  displayName: string,
): BigQueryIngest {
  const injectMetadata = (items: readonly RawItemRow[]): readonly RawItemRow[] =>
    items.map((item) => ({
      ...item,
      metadata: {
        ...(typeof item.metadata === "object" && item.metadata !== null ? item.metadata : {}),
        sourceDisplayName: displayName,
      },
    }));

  return {
    loadItems: (items, runId) => ingest.loadItems(injectMetadata(items), runId),
    mergeItems: (items, mergeKeys) => ingest.mergeItems(injectMetadata(items), mergeKeys),
  };
}

// --- Live implementation ---

export const BigQueryIngestLive = Layer.effect(
  BigQueryIngest,
  Effect.map(BigQueryClient, (client) => {
    /**
     * Execute exactly one MERGE statement for a pre-sized batch of rows.
     * `mergeItems` below splits, dedupes and loops; this builds and runs the SQL.
     */
    const mergeOneBatch = (
      items: readonly RawItemRow[],
      mergeKeys: readonly string[],
    ): Effect.Effect<MergeResult, BigQueryAuthError | BigQueryWriteError> => {
      if (items.length === 0) {
        return Effect.succeed({ insertedCount: 0, mergedCount: 0, updatedCount: 0 });
      }

      return Effect.tryPromise({
        catch: (e) =>
          new BigQueryWriteError({
            failedRows: items.length,
            message: `BigQuery MERGE failed: ${String(e)}`,
          }),
        try: async () => {
          const fullTable = `\`${client.instance.projectId}.${client.dataset}.${client.table}\``;

          // Build MERGE condition from mergeKeys
          const onCondition = mergeKeys
            .map((key) => `target.${key} = source.${key}`)
            .join(" AND ");

          // All columns except the merge keys for the UPDATE SET clause
          const allColumns = [
            "row_id", "source", "source_item_id", "content_type", "category",
            "title", "published_at", "ingested_at", "content_hash", "run_id",
            "metadata", "tags",
          ];
          const updateColumns = allColumns.filter((c) => !mergeKeys.includes(c));

          const updateSet = updateColumns
            .map((col) => `target.${col} = source.${col}`)
            .join(", ");

          const insertColumns = allColumns.join(", ");
          const insertValues = allColumns.map((col) => `source.${col}`).join(", ");

          // Build the source rows as a STRUCT array
          const sourceRows = items.map((item) => {
            const meta = item.metadata != null ? JSON.stringify(item.metadata) : null;
            const tags = item.tags != null ? JSON.stringify(item.tags) : "[]";
            return `STRUCT(
              ${sqlString(item.row_id)} AS row_id,
              ${sqlString(item.source)} AS source,
              ${sqlString(item.source_item_id)} AS source_item_id,
              ${sqlString(item.content_type)} AS content_type,
              ${sqlString(item.category)} AS category,
              ${sqlString(item.title)} AS title,
              TIMESTAMP(${sqlString(item.published_at)}) AS published_at,
              TIMESTAMP(${sqlString(item.ingested_at)}) AS ingested_at,
              ${sqlString(item.content_hash)} AS content_hash,
              ${sqlString(item.run_id)} AS run_id,
              PARSE_JSON(${sqlString(meta ?? "{}")}) AS metadata,
              JSON_VALUE_ARRAY(${sqlString(tags)}) AS tags
            )`;
          });

          const mergeQuery = `
            MERGE ${fullTable} AS target
            USING UNNEST([${sourceRows.join(",\n")}]) AS source
            ON ${onCondition}
            WHEN MATCHED THEN
              UPDATE SET ${updateSet}
            WHEN NOT MATCHED THEN
              INSERT (${insertColumns})
              VALUES (${insertValues})
          `;

          const [job] = await client.instance.createQueryJob({ query: mergeQuery });
          await job.getQueryResults();

          // BQ MERGE returns numDmlAffectedRows in the job metadata
          const metadata = job.metadata;
          const stats = metadata?.statistics?.query?.dmlStats;
          const inserted = Number(stats?.insertedRowCount ?? items.length);
          const updated = Number(stats?.updatedRowCount ?? 0);

          return {
            insertedCount: inserted,
            mergedCount: inserted + updated,
            updatedCount: updated,
          };
        },
      }).pipe(
        Effect.tap((r) =>
          Effect.all([
            Effect.annotateCurrentSpan("bq.insertedCount", r.insertedCount),
            Effect.annotateCurrentSpan("bq.updatedCount", r.updatedCount),
            Effect.annotateCurrentSpan("bq.mergedCount", r.mergedCount),
          ])
        ),
        Effect.retry({
          schedule: BQ_RETRY_SCHEDULE,
          while: isConcurrencyError,
        }),
        Effect.withSpan("bqWrite.mergeStatement", {
          attributes: { itemCount: items.length, mergeKeys: mergeKeys.join(",") },
        })
      );
    };

    return {
    loadItems: (
      items: readonly RawItemRow[],
      _runId: string,
    ): Effect.Effect<LoadResult, BigQueryAuthError | BigQueryWriteError> => {
      if (items.length === 0) {
        return Effect.succeed({ insertedCount: 0, skippedCount: 0 });
      }

      // Deduplicate within the batch by row_id
      const seen = new Set<string>();
      const unique: RawItemRow[] = [];
      let skipped = 0;
      for (const item of items) {
        if (seen.has(item.row_id)) {
          skipped++;
        } else {
          seen.add(item.row_id);
          unique.push(item);
        }
      }

      return Effect.tryPromise({
        catch: (e) => {
          // Extract per-row details from PartialFailureError
          const MAX_DETAIL_SAMPLES = 10;
          let details: undefined | { message: string; reason: string; row_id?: string }[];
          let totalFailedRows: number | undefined;

          if (
            e != null &&
            typeof e === "object" &&
            "errors" in e &&
            Array.isArray(e.errors)
          ) {
            const rawErrors: { errors?: { message?: string; reason?: string }[]; row?: { row_id?: string } }[] = e.errors;
            totalFailedRows = rawErrors.length;
            details = rawErrors.slice(0, MAX_DETAIL_SAMPLES).map((rowErr) => ({
              message: rowErr.errors?.[0]?.message ?? "unknown",
              reason: rowErr.errors?.[0]?.reason ?? "unknown",
              row_id: rowErr.row?.row_id,
            }));
          }

          const message = e instanceof Error
            ? `BigQuery insert failed: ${e.message}`
            : `BigQuery insert failed: ${String(e)}`;

          return new BigQueryWriteError({
            details,
            failedRows: totalFailedRows ?? unique.length,
            message,
            totalFailedRows,
          });
        },
        try: async () => {
          const table = client.instance
            .dataset(client.dataset)
            .table(client.table);

          // BigQuery JSON columns require metadata as a JSON string for streaming inserts
          const rows = unique.map((item) => ({
            ...item,
            metadata:
              item.metadata != null
                ? JSON.stringify(item.metadata)
                : null,
          }));

          await table.insert(
            rows.map((row) => ({
              insertId: createHash("sha256").update(row.row_id).digest("hex").slice(0, 64),
              json: row,
            })),
            { ignoreUnknownValues: false, raw: true, skipInvalidRows: false },
          );

          return { insertedCount: unique.length, skippedCount: skipped };
        },
      }).pipe(
        Effect.tap((r) =>
          Effect.all([
            Effect.annotateCurrentSpan("bq.insertedCount", r.insertedCount),
            Effect.annotateCurrentSpan("bq.skippedCount", r.skippedCount),
          ])
        ),
        Effect.withSpan("bqWrite.load", { attributes: { itemCount: items.length } })
      );
    },


    mergeItems: (
      items: readonly RawItemRow[],
      mergeKeys: readonly string[],
    ): Effect.Effect<MergeResult, BigQueryAuthError | BigQueryWriteError> => {
      if (items.length === 0) {
        return Effect.succeed({ insertedCount: 0, mergedCount: 0, updatedCount: 0 });
      }

      // A MERGE whose UNNEST source holds two rows sharing a key cannot resolve
      // a single target row ("Scalar subquery produced more than one element"),
      // so collapse by identity first. Later rows win: they hold the fresher
      // observation of the same item.
      const deduped = dedupeRowsByMergeKey(items, mergeKeys);

      // Split into statements that fit BigQuery's 1,024K statement limit. Row
      // count is not a safe proxy — a decklist row carries ~2.3KB of JSON card
      // metadata while an article row is a few hundred bytes, so a single
      // 800-decklist tournament overflowed a limit that is fine for articles.
      const batches = chunkRowsForMerge(deduped, MAX_MERGE_STATEMENT_BYTES, mergeKeys);

      return Effect.gen(function* () {
        let inserted = 0;
        let updated = 0;
        for (const batch of batches) {
          const result = yield* mergeOneBatch(batch, mergeKeys);
          inserted += result.insertedCount;
          updated += result.updatedCount;
        }
        return { insertedCount: inserted, mergedCount: inserted + updated, updatedCount: updated };
      }).pipe(
        Effect.retry({ schedule: BQ_RETRY_SCHEDULE, while: isConcurrencyError }),
        Effect.withSpan("bqWrite.merge", {
          attributes: {
            batchCount: batches.length,
            itemCount: items.length,
            mergeKeys: mergeKeys.join(","),
          },
        })
      );
    },
    };
  }),
);

// --- Helpers ---

/** Escape a string value for use in a BigQuery SQL literal. */
export { sqlString } from "./sql-string.js";
