/**
 * Backfill Limitless deck-list variant fields onto existing BQ rows.
 *
 * Untracked local ops script (pattern mirrors run-reddit-posts-local.ts).
 * NOT part of the scheduled ingest — must be run manually against prod BQ.
 *
 * Why this exists:
 *   The `limitless-decklists` source now captures Limitless's fine-grained
 *   variant classification (variant_id + variant_name) from the standings HTML.
 *   Rows ingested before that change lack those fields. This script re-runs
 *   `discover` with an empty watermark and calls `work` for every deck in the
 *   3-month window, appending fresh rows to raw_items. Because
 *   `fetchDecklists` uses ROW_NUMBER() OVER (PARTITION BY source_item_id ORDER
 *   BY ingested_at DESC), the new rows immediately supersede stale rows for
 *   every downstream query.
 *
 * Usage:
 *   GOOGLE_CLOUD_PROJECT=pokedojo-prod pnpm tsx apps/ingest/src/scripts/backfill-limitless-variants-local.ts
 *
 * Expected runtime: ~1hr for a full 3-month window (~4K decks @ ~1 req/sec).
 * Safe to Ctrl-C: rows written up to that point already supersede stale rows
 * for their source_item_id; nothing to roll back.
 */
/* eslint-disable no-console */
import type { WorkUnit } from "@pokedojo/ingest-framework";

import { Duration, Effect, Layer } from "effect";

import { BigQueryClientLive } from "../bigquery/client.js";
import { BigQueryIngest, BigQueryIngestLive, withDisplayName } from "../bigquery/ingest.js";
import { makeLimitlessDecklistSource } from "../sources/limitless-decklist-source.js";

const REQ_DELAY_MS = 1_000;
const RUN_ID = `backfill-variants-${new Date().toISOString().replace(/[:.]/g, "-")}`;

const BigQueryStack = BigQueryIngestLive.pipe(Layer.provide(BigQueryClientLive));

const program = Effect.gen(function* () {
  const bqIngest = withDisplayName(yield* BigQueryIngest, "Limitless TCG");
  const source = makeLimitlessDecklistSource({ bqIngest });

  yield* Effect.log(`Backfill run: ${RUN_ID}`);
  yield* Effect.log(`Rate limit:   1 req / ${REQ_DELAY_MS}ms`);

  yield* Effect.log("Discovering units (empty watermark — 3-month window)…");
  const allUnits = yield* source.discover({ lastRun: null, params: {} });
  yield* Effect.log(`Discovered ${allUnits.length} deck-list units.`);
  const limit = process.env.LIMIT === undefined ? allUnits.length : Number.parseInt(process.env.LIMIT, 10);
  const units = allUnits.slice(0, limit);
  if (limit < allUnits.length) {
    yield* Effect.log(`LIMIT=${limit} — processing first ${units.length} only.`);
  }

  const failures: { id: string; reason: string }[] = [];
  let ok = 0;
  let failed = 0;

  for (let i = 0; i < units.length; i++) {
    const unit: WorkUnit = units[i];
    const progress = `[${i + 1}/${units.length}]`;
    const result = yield* source
      .work(unit, { runId: RUN_ID, source: "limitless-decklists" })
      .pipe(Effect.either);
    if (result._tag === "Right") {
      ok += 1;
      if (i % 25 === 0) {
        yield* Effect.log(`${progress}  ok=${ok} failed=${failed}  (last: ${unit.id})`);
      }
    } else {
      failed += 1;
      const reason = result.left.message;
      failures.push({ id: unit.id, reason });
      yield* Effect.logWarning(`${progress}  FAIL ${unit.id}: ${reason}`);
    }
    yield* Effect.sleep(Duration.millis(REQ_DELAY_MS));
  }

  yield* Effect.log(`Backfill complete. ok=${ok} failed=${failed}`);
  if (failures.length > 0) {
    yield* Effect.log("Failures:");
    for (const f of failures.slice(0, 20)) {
      yield* Effect.log(`  ${f.id}: ${f.reason}`);
    }
    if (failures.length > 20) {
      yield* Effect.log(`  … +${failures.length - 20} more`);
    }
  }
  const project = process.env.GOOGLE_CLOUD_PROJECT ?? "<project>";
  yield* Effect.log(
    `\nVerify with:\n  bq query --use_legacy_sql=false 'SELECT COUNT(*) AS total, COUNTIF(JSON_VALUE(metadata, "$.variant_name") IS NOT NULL) AS with_variant FROM \`${project}.pokedojo_ingest.raw_items\` WHERE source = "limitless" AND content_type = "deck_list" AND ingested_at >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL 90 DAY)'`,
  );
});

Effect.runPromise(program.pipe(Effect.provide(BigQueryStack))).catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
