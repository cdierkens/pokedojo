/**
 * One-shot / manual runner for the card-normalizer pipeline.
 *
 * The pipeline itself is defined in `apps/ingest/src/transform/card-normalizer/`
 * but was never wired into `apps/ingest/src/index.ts` or the dispatcher. This
 * script fills that gap: query BQ for all tcgdex card/set rows, run the
 * normalize pass, and write the projected docs to Firestore.
 *
 * Usage:
 *   pnpm --filter @pokedojo/ingest tsx src/scripts/run-card-normalizer.ts
 *   pnpm --filter @pokedojo/ingest tsx src/scripts/run-card-normalizer.ts --dry-run
 *   pnpm --filter @pokedojo/ingest tsx src/scripts/run-card-normalizer.ts --since 2026-06-01
 */
import { BigQuery } from "@google-cloud/bigquery";
import { Firestore } from "@google-cloud/firestore";
import { Effect, Schema } from "effect";

import type { PassContext } from "../transform/types.js";

import { RawItemRowSchema } from "../bigquery/schema.js";
import { normalizePass } from "../transform/card-normalizer/pass-normalize.js";
import { createCardNormalizerSink } from "../transform/card-normalizer/sink.js";

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const sinceFlag = args.indexOf("--since");
const since = sinceFlag >= 0 ? args[sinceFlag + 1] : undefined;

const DATASET = process.env.BIGQUERY_DATASET ?? "pokedojo_ingest";
const TABLE = process.env.BIGQUERY_TABLE ?? "raw_items";
const PROJECT_ID = process.env.GCLOUD_PROJECT ?? process.env.GOOGLE_CLOUD_PROJECT ?? "pokemon-496719";

/** Fetch the latest row per source_item_id from tcgdex, for cards + sets. */
async function fetchRows(): Promise<unknown[]> {
  const bq = new BigQuery({ projectId: PROJECT_ID });
  const params: Record<string, unknown> = {};
  const conditions = [`source = "tcgdex"`, `content_type IN ("card", "set")`];
  if (since !== undefined) {
    conditions.push("ingested_at > @since");
    params.since = since;
  }
  const sql = `
    WITH ranked AS (
      SELECT
        *,
        ROW_NUMBER() OVER (
          PARTITION BY source_item_id
          ORDER BY ingested_at DESC
        ) AS rn
      FROM \`${DATASET}.${TABLE}\`
      WHERE ${conditions.join(" AND ")}
    )
    SELECT * EXCEPT(rn) FROM ranked WHERE rn = 1
  `;
  // eslint-disable-next-line no-console
  console.log(`[run-card-normalizer] Querying BQ (since=${since ?? "all"})…`);
  const [rows] = await bq.query({ params, query: sql });
  return rows;
}

/** Coerce BQ timestamp objects to plain ISO strings so the schema decoder accepts them. */
function normalize(row: unknown): unknown {
  if (row === null || typeof row !== "object") return row;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    if (v !== null && typeof v === "object" && "value" in v && typeof v.value === "string") {
      out[k] = v.value;
    } else {
      out[k] = v;
    }
  }
  return out;
}

const program = Effect.gen(function* () {
  const rawRows = yield* Effect.tryPromise({
    catch: (e) => new Error(`BQ fetch failed: ${String(e)}`),
    try: fetchRows,
  });

  yield* Effect.logInfo(`[run-card-normalizer] Fetched ${rawRows.length} rows from BQ`);

  const items = yield* Effect.forEach(
    rawRows,
    (r) =>
      Schema.decodeUnknown(RawItemRowSchema, { onExcessProperty: "ignore" })(normalize(r)),
    { concurrency: "unbounded" },
  );

  // Diagnostic: metadata may come back from BQ as a JSON string, not an object.
  if (items.length > 0) {
    const sample = items[0]!;
    // eslint-disable-next-line no-console
    console.log(
      `[run-card-normalizer] sample metadata typeof=${typeof sample.metadata}`,
      typeof sample.metadata === "string" ? sample.metadata.slice(0, 120) : "(object)",
    );
  }

  const setRows = items.filter((r) => r.content_type === "set");
  const cardRows = items.filter((r) => r.content_type === "card");
  yield* Effect.logInfo(`[run-card-normalizer]   sets=${setRows.length} cards=${cardRows.length}`);

  const runId = `card-normalizer:${Date.now()}`;
  const notCalled = <A>(): Effect.Effect<A, never> =>
    Effect.dieMessage("[run-card-normalizer] LLM must not be called from the card-normalizer pass");
  const ctx: PassContext = {
    llm: {
      createContextCache: () => notCalled(),
      deleteContextCache: () => notCalled(),
      generateContent: () => notCalled(),
      generateJson: () => notCalled(),
      generateWithCache: () => notCalled(),
    },
    params: {},
    passOutputs: {},
    runId,
  };

  const normalized = yield* normalizePass.execute(items, ctx);
  yield* Effect.logInfo(`[run-card-normalizer] Normalized ${normalized.length} docs`);

  if (dryRun) {
    yield* Effect.logInfo("[run-card-normalizer] DRY RUN — skipping Firestore write");
    return;
  }

  const db = new Firestore({ projectId: PROJECT_ID });
  const sink = createCardNormalizerSink(db);
  const result = yield* sink.write(normalized, {
    params: {},
    pipelineName: "card-normalizer",
    runId,
  });
  yield* Effect.logInfo(`[run-card-normalizer] ✅ Wrote ${result.documentsWritten} docs to Firestore`);
});

Effect.runPromise(program).catch((err: unknown) => {
  // eslint-disable-next-line no-console
  console.error(err);
  process.exit(1);
});
