/**
 * Deduplicate `raw_items`, keeping the most recent row per row identity.
 *
 * ## Why this is a rebuild and not a DELETE
 *
 * The table is partitioned by `DATE(ingested_at)`, so a partition-scoped DELETE
 * would be cheap — but DELETE cannot express "delete all but one row per
 * identity". Measured on 2026-10-02:
 *
 *   rows_total                262,286
 *   distinct (item,src,type)   52,153   <- the dedup target
 *   fully-distinct rows        241,516
 *
 * 20,770 rows are byte-identical to another row on every column, and even the
 * full 6-field tuple (identity + ingested_at + run_id + row_id) has 20,770
 * collisions. So `DELETE ... WHERE key IN (SELECT key ... WHERE rn > 1)` would
 * match the *survivor* as well wherever it shares a partition with a loser, and
 * could delete the row we intend to keep. There is no rowid to disambiguate.
 *
 * Instead this rewrites the table in place with `CREATE OR REPLACE TABLE`,
 * filtered to `ROW_NUMBER() = 1`. Keeping the same table name means readers
 * (the transformers in apps/ingest/src/transform) never observe a missing
 * table, which a rename-swap would.
 *
 * ## Which row survives
 *
 * The latest `ingested_at` per identity — matching what readers already do:
 * `queryLatestPerItem` and `dedupBySourceItem` both collapse with
 * `ROW_NUMBER() OVER (PARTITION BY source_item_id ORDER BY ingested_at DESC)`.
 * So this changes no query result; it only removes rows nothing reads.
 *
 * ## Safety
 *
 * - Dry run by default. `--execute` is required to write anything.
 * - Always takes a full backup table first and prints its name.
 * - Verifies row count and distinct-identity count after the rewrite, and aborts
 *   loudly if they disagree with the plan.
 *
 * ## Storage note
 *
 * The table is ~310 MB. Deduplicating to ~60 MB saves roughly $0.005/month at
 * BigQuery standard storage rates. This is a hygiene operation, not a cost one.
 * Run it when correctness of the table matters more than the swap.
 *
 * Usage:
 *   pnpm --filter @pokedojo/ingest tsx src/scripts/dedupe-raw-items.ts
 *   pnpm --filter @pokedojo/ingest tsx src/scripts/dedupe-raw-items.ts --execute
 *   pnpm --filter @pokedojo/ingest tsx src/scripts/dedupe-raw-items.ts --skip-backup
 *   pnpm --filter @pokedojo/ingest tsx src/scripts/dedupe-raw-items.ts --drop-backup --backup-table raw_items_backup_20261002054726
 */
import { BigQuery } from "@google-cloud/bigquery";
import { Cause, Effect, Exit } from "effect";

const args = process.argv.slice(2);
const execute = args.includes("--execute");
const skipBackup = args.includes("--skip-backup");
const dropBackup = args.includes("--drop-backup");
const backupFlag = args.indexOf("--backup-table");
/**
 * A previous run's backup name cannot be recomputed — it embeds that run's
 * timestamp — so dropping one requires being told which table.
 */
const backupOverride = backupFlag >= 0 ? args[backupFlag + 1] : undefined;

const PROJECT = process.env.GOOGLE_CLOUD_PROJECT ?? "pokemon-496719";
const DATASET = process.env.BIGQUERY_DATASET ?? "pokedojo_ingest";
const TABLE = process.env.BIGQUERY_TABLE ?? "raw_items";

/** BigQuery returns TIMESTAMP as a client object; render it for humans. */
function iso(value: unknown): string {
  if (value == null) return "n/a";
  if (typeof value === "string") return value;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "object") {
    // BigQuery's client wraps TIMESTAMP as { value: string }
    const record: Record<string, unknown> = { ...value };
    return typeof record.value === "string" ? record.value : JSON.stringify(record);
  }
  return String(value);
}

const FULL_TABLE = `\`${PROJECT}.${DATASET}.${TABLE}\``;
const BACKUP_TABLE = `${DATASET}.${TABLE}_backup_${new Date().toISOString().replace(/[-:T]/g, "").slice(0, 15)}`;

/**
 * Row identity for de-duplication. Must stay in sync with MERGE_KEYS in
 * ../bigquery/ingest.ts — the same tuple the write path upserts on.
 */
const IDENTITY = "source_item_id, source, content_type";

/** DDL traits copied from the existing table so the rewrite preserves them. */
const PARTITION_BY = "PARTITION BY DATE(ingested_at)";
const CLUSTER_BY = "CLUSTER BY source, category";

const program = Effect.gen(function* () {
  const bq = new BigQuery({ projectId: PROJECT });
  const query = (sql: string) => Effect.promise(() => bq.query({ query: sql }));

  const stamp = new Date().toISOString();
  yield* Effect.log(`raw_items dedup — ${execute ? "EXECUTE" : "DRY RUN"} (${stamp})`);

  // --- Plan ---------------------------------------------------------------
  const [planRows] = yield* query(`
    SELECT
      COUNT(*) AS rows_total,
      COUNT(DISTINCT TO_JSON_STRING(STRUCT(${IDENTITY}))) AS rows_expected_after,
      COUNT(DISTINCT source) AS sources,
      MIN(ingested_at) AS oldest,
      MAX(ingested_at) AS newest
    FROM ${FULL_TABLE}
  `);
  const plan = planRows[0];

  if (plan === undefined) {
    return yield* Effect.fail(new Error("Could not read plan from BigQuery"));
  }

  const toRemove = Number(plan.rows_total) - Number(plan.rows_expected_after);

  yield* Effect.log(
    `rows: ${plan.rows_total} -> ${plan.rows_expected_after} (removing ${toRemove}, ${(
      (100 * toRemove) / Number(plan.rows_total)
    ).toFixed(1)}%)`,
  );
  yield* Effect.log(`sources: ${plan.sources}  window: ${iso(plan.oldest)} .. ${iso(plan.newest)}`);

  // --- Per-source breakdown so the reviewer sees what changes --------------
  const [bySource] = yield* query(`
    SELECT
      source,
      content_type,
      COUNT(*) AS rows_total,
      COUNT(DISTINCT TO_JSON_STRING(STRUCT(${IDENTITY}))) AS rows_after
    FROM ${FULL_TABLE}
    GROUP BY source, content_type
    HAVING rows_total > rows_after
    ORDER BY rows_total DESC
  `);
  yield* Effect.log("duplicates by source (removed / kept):");
  for (const row of bySource) {
    const kept = Number(row.rows_after);
    const total = Number(row.rows_total);
    yield* Effect.log(
      `  ${String(row.source).padEnd(14)} ${String(row.content_type).padEnd(18)} ${String(
        total - kept,
      ).padStart(7)} / ${String(kept).padStart(7)}`,
    );
  }

  if (dropBackup) {
    const target = backupOverride ?? BACKUP_TABLE;
    if (!execute) {
      yield* Effect.log("");
      yield* Effect.log(`Dry run — would drop ${target}. Re-run with --execute to confirm.`);
      return;
    }
    const name = target.includes(".") ? target.split(".").pop() ?? target : target;
    yield* Effect.log(`Dropping backup table ${DATASET}.${name} ...`);
    yield* Effect.promise(() => bq.dataset(DATASET).table(name).delete());
    yield* Effect.log("Backup dropped.");
    return;
  }

  if (toRemove === 0) {
    yield* Effect.log("No duplicates. Nothing to do.");
    return;
  }

  if (!execute) {
    yield* Effect.log("");
    yield* Effect.log("Dry run — no changes made. Re-run with --execute to apply.");
    return;
  }

  // --- Backup -------------------------------------------------------------
  if (skipBackup) {
    yield* Effect.log("WARNING: --skip-backup given; the old rows will be unrecoverable.");
  } else {
    yield* Effect.log(`Backing up to ${BACKUP_TABLE} ...`);
    // `bq.query` awaits DDL completion; `bq.createQueryJob` is fire-and-forget
    // and would let the verification below race the table creation.
    yield* Effect.promise(() =>
      bq.query({
        query: `CREATE OR REPLACE TABLE \`${BACKUP_TABLE}\` ${PARTITION_BY} ${CLUSTER_BY} AS SELECT * FROM ${FULL_TABLE}`,
      }),
    );
    const [backupRows] = yield* query(
      `SELECT COUNT(*) AS n FROM \`${PROJECT}.${BACKUP_TABLE}\``,
    );
    const backedUp = Number(backupRows[0]?.n ?? 0);
    if (backedUp !== Number(plan.rows_total)) {
      return yield* Effect.fail(
        new Error(
          `Backup verification failed: expected ${plan.rows_total} rows, got ${backedUp}. Aborting.`,
        ),
      );
    }
    yield* Effect.log(`Backup verified: ${backedUp} rows in ${BACKUP_TABLE}`);
  }

  // --- Rewrite ------------------------------------------------------------
  yield* Effect.log("Rewriting raw_items, keeping the latest row per identity ...");
  yield* Effect.promise(() =>
    bq.query({
      query: `
        CREATE OR REPLACE TABLE ${FULL_TABLE} ${PARTITION_BY} ${CLUSTER_BY}
        AS
        SELECT * EXCEPT (_dup_rank)
        FROM (
          SELECT
            *,
            ROW_NUMBER() OVER (
              PARTITION BY ${IDENTITY}
              ORDER BY ingested_at DESC
            ) AS _dup_rank
          FROM ${FULL_TABLE}
        )
        WHERE _dup_rank = 1
      `,
    }),
  );

  // --- Verify -------------------------------------------------------------
  const [after] = yield* query(`
    SELECT
      COUNT(*) AS rows_now,
      COUNT(DISTINCT TO_JSON_STRING(STRUCT(${IDENTITY}))) AS distinct_now
    FROM ${FULL_TABLE}
  `);
  const rowsNow = Number(after[0]?.rows_now ?? 0);
  const distinctNow = Number(after[0]?.distinct_now ?? 0);

  if (rowsNow !== Number(plan.rows_expected_after) || distinctNow !== rowsNow) {
    yield* Effect.log(`rows_now=${rowsNow} distinct_now=${distinctNow}`);
    return yield* Effect.fail(
      new Error(
        "Verification failed after rewrite. Restore with:\n" +
          `  bq query --use_legacy_sql=false 'CREATE OR REPLACE TABLE ${FULL_TABLE} ${PARTITION_BY} ${CLUSTER_BY} AS SELECT * FROM \`${PROJECT}.${BACKUP_TABLE}\`'`,
      ),
    );
  }

  yield* Effect.log(`Verified: ${rowsNow} rows, all identities distinct.`);
  if (!skipBackup) {
    yield* Effect.log(`Backup retained at ${BACKUP_TABLE}. Drop it with --drop-backup when satisfied.`);
  }
});

const exit = await Effect.runPromiseExit(program);

if (Exit.isFailure(exit)) {
  const cause = Cause.squash(exit.cause);
  Effect.runSync(
    Effect.logError(
      `FAILED: ${cause instanceof Error ? cause.message : Cause.pretty(exit.cause)}`,
    ),
  );
  process.exitCode = 1;
}
