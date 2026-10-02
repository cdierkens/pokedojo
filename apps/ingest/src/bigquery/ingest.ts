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
  buildMergeQuery,
  chunkRowsForMerge,
  dedupeRowsByMergeKey,
  MAX_MERGE_STATEMENT_BYTES,
  isConcurrencyError as sharedIsConcurrencyError,
} from "./merge-batch.js";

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

/**
 * Resolve the per-instance DML permit count, or `null` if the configured value
 * is unusable.
 *
 * A bad value must not be silently tolerated. `NaN` makes Effect's semaphore
 * never block (every comparison against NaN is false), which would re-open
 * exactly the ceiling this exists to enforce; zero or a negative value makes
 * every write wait forever.
 *
 * MAX_INSTANCES x the result must stay at or below BigQuery's 20-statement
 * per-table queue. The ingest service runs at maxScale 5; production sets
 * BQ_MAX_CONCURRENT_DML=3 (see infra/ingest.ts) for 5 x 3 = 15, leaving
 * headroom. The unset default is 4, i.e. 5 x 4 = 20, which is exactly the
 * ceiling and so has none.
 */
export function parseMaxConcurrentDml(raw: string | undefined): null | number {
  if (raw === undefined || raw.trim() === "") return 4;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 1) return null;
  return Math.floor(parsed);
}

const configuredDmlPermits = parseMaxConcurrentDml(process.env.BQ_MAX_CONCURRENT_DML);
if (configuredDmlPermits === null) {
  // A misconfiguration is a defect, not a recoverable error, so it dies rather
  // than joining the typed error channel. Running it eagerly means a bad deploy
  // fails at boot instead of silently disarming the bound.
  Effect.runSync(
    Effect.die(
      new Error(
        `BQ_MAX_CONCURRENT_DML must be a finite number >= 1, received ${JSON.stringify(process.env.BQ_MAX_CONCURRENT_DML)}`,
      ),
    ),
  );
}

export const MAX_CONCURRENT_DML_PER_INSTANCE: number = configuredDmlPermits ?? 4;

/**
 * Admission control for DML against `raw_items`.
 *
 * BigQuery runs at most 2 mutating DML statements concurrently PER TABLE and
 * queues up to 20; past that a statement fails with "Resources exceeded during
 * query execution: Too many DML statements outstanding ... limit is 20". Every
 * source competes for that one queue, so an unbounded writer can exceed it from
 * Cloud Run's instances alone.
 *
 * This lives at MODULE SCOPE on purpose. If it were built inside a Layer, a
 * future refactor that wrapped BigQueryIngestLive in a per-request
 * `Effect.provide` would hand every request its own permits and silently
 * restore the unbounded behaviour this exists to prevent. Module scope is
 * process-global, so it holds for the HTTP server and for the scripts/* entry
 * points that build BigQueryIngestLive themselves.
 */
const dmlSemaphore = Effect.runSync(Effect.makeSemaphore(MAX_CONCURRENT_DML_PER_INSTANCE));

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

/** Fully-qualified `project.dataset.table`, used to build MERGE targets. */
export interface BigQueryIngestDeps {
  readonly fullTable: string;
  /**
   * Run one MERGE statement. Injected so tests can observe real concurrency
   * without standing up a BigQueryClient, which is tagged as the full
   * ~35-member BigQuery class and therefore not cleanly doubleable here.
   */
  readonly runStatement: RunMergeStatement;
  /**
   * Legacy streaming-insert path, retired as the primary write by ADR 0010.
   * Takes rows already shaped for insert; the caller owns insertId hashing.
   */
  readonly streamInsert: (rows: readonly Record<string, unknown>[]) => Promise<void>;
}

// --- Live implementation ---

/** Executes one MERGE statement and reports how many rows it affected. */
export type RunMergeStatement = (
  query: string,
  items: readonly RawItemRow[],
) => Promise<MergeResult>;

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

const runMergeOnClient = async (
  client: BigQueryClient,
  query: string,
  items: readonly RawItemRow[],
): Promise<MergeResult> => {
  const [job] = await client.instance.createQueryJob({ query });
  await job.getQueryResults();

  // BQ MERGE reports numDmlAffectedRows in the job metadata.
  const stats = job.metadata?.statistics?.query?.dmlStats;
  const inserted = Number(stats?.insertedRowCount ?? items.length);
  const updated = Number(stats?.updatedRowCount ?? 0);
  return { insertedCount: inserted, mergedCount: inserted + updated, updatedCount: updated };
};

export const makeBigQueryIngest = (deps: BigQueryIngestDeps): BigQueryIngest => {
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

      const statement = Effect.tryPromise({
        catch: (e) =>
          new BigQueryWriteError({
            failedRows: items.length,
            message: `BigQuery MERGE failed: ${String(e)}`,
          }),
        try: async () => {
          const mergeQuery = buildMergeQuery(items, mergeKeys, deps.fullTable);
          return await deps.runStatement(mergeQuery, items);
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

      // Hold one permit for the whole statement, retries included, so that
      // MAX_INSTANCES x MAX_CONCURRENT_DML_PER_INSTANCE stays inside BigQuery's
      // per-table queue ceiling.
      return dmlSemaphore.withPermits(1)(statement);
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
          // BigQuery JSON columns require metadata as a JSON string for streaming inserts
          const rows = unique.map((item) => ({
            ...item,
            metadata: item.metadata != null ? JSON.stringify(item.metadata) : null,
          }));

          await deps.streamInsert(
            rows.map((row) => ({
              insertId: createHash("sha256").update(row.row_id).digest("hex").slice(0, 64),
              json: row,
            })),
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
      const { droppedCount, rows: deduped } = dedupeRowsByMergeKey(items, mergeKeys);

      // Split into statements that fit BigQuery's 1,024K statement limit. Row
      // count is not a safe proxy — a decklist row carries ~2.3KB of JSON card
      // metadata while an article row is a few hundred bytes, so a single
      // 800-decklist tournament overflowed a limit that is fine for articles.
      const batches = chunkRowsForMerge(deduped, MAX_MERGE_STATEMENT_BYTES, mergeKeys);

      return Effect.gen(function* () {
        // Row loss must be observable. A silently dropped row is invisible until
        // someone notices missing data downstream.
        if (droppedCount > 0) {
          yield* Effect.logWarning(
            `bq.merge: collapsed ${String(droppedCount)} duplicate row(s) by ${mergeKeys.join(",")} in one batch; the last observation of each identity was kept.`,
          );
        }

        let inserted = 0;
        let updated = 0;
        for (const batch of batches) {
          const result = yield* mergeOneBatch(batch, mergeKeys);
          inserted += result.insertedCount;
          updated += result.updatedCount;
        }
        return { insertedCount: inserted, mergedCount: inserted + updated, updatedCount: updated };
      }).pipe(
        // No outer retry: mergeOneBatch already retries per statement. Retrying
        // the outer loop would re-issue already-committed statements against the
        // table, which is exactly what triggers "Too many DML statements
        // outstanding" in the first place.
        Effect.withSpan("bqWrite.merge", {
          attributes: {
            batchCount: batches.length,
            droppedRowCount: droppedCount,
            itemCount: items.length,
            mergeKeys: mergeKeys.join(","),
          },
        })
      );
    },
  };
};

export const BigQueryIngestLive = Layer.effect(
  BigQueryIngest,
  Effect.gen(function* () {
    const client = yield* BigQueryClient;
    return makeBigQueryIngest({
      fullTable: `\`${client.instance.projectId}.${client.dataset}.${client.table}\``,
      runStatement: (query, items) => runMergeOnClient(client, query, items),
      streamInsert: async (rows) => {
        await client.instance
          .dataset(client.dataset)
          .table(client.table)
          .insert(rows, { ignoreUnknownValues: false, raw: true, skipInvalidRows: false });
      },
    });
  }),
);

// --- Helpers ---

/** Escape a string value for use in a BigQuery SQL literal. */
export { sqlString } from "./sql-string.js";
