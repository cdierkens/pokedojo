import { Effect } from "effect";
import { setTimeout as delay } from "node:timers/promises";
import { describe, expect, it } from "vitest";

import type { RawItemRow } from "./schema.js";

import {
  makeBigQueryIngest,
  MAX_CONCURRENT_DML_PER_INSTANCE,
  parseMaxConcurrentDml,
} from "./ingest.js";

/**
 * BigQuery runs at most 2 mutating DML statements concurrently per table and
 * queues up to 20 more; anything beyond that fails with "Resources exceeded
 * during query execution: Too many DML statements outstanding ... limit is 20".
 *
 * That ceiling is per TABLE and project-wide, so every source competes for the
 * same slots. The ingest Cloud Run service runs at maxScale 5, so an unbounded
 * writer can put far more than 22 statements in flight from its instances alone.
 *
 * These tests drive the REAL write path through `makeBigQueryIngest`, with the
 * statement runner injected as a plain function. An earlier version asserted
 * against local literals and a local copy of the parse logic, so it would still
 * have passed if the production parser regressed or the `withPermits` wrap were
 * deleted.
 */
/**
 * These mirror the DEPLOYED Cloud Run config in infra/ingest.ts. They are
 * duplicated deliberately so that bumping maxInstanceCount there without
 * reconsidering BQ_MAX_CONCURRENT_DML breaks this test rather than silently
 * re-opening the DML ceiling. Keep in step with:
 *   infra/ingest.ts  ->  maxInstanceCount, envs.BQ_MAX_CONCURRENT_DML
 */
const INGEST_MAX_SCALE = 5; // maxInstanceCount
const DEPLOYED_DML_PERMITS = 3; // envs.BQ_MAX_CONCURRENT_DML
const BIGQUERY_QUEUED_DML_CEILING = 20;
const MERGE_KEYS = ["source_item_id", "source", "content_type"];
const ROWS_PER_CALL = 4; // ADR 0010: one MERGE job per call, never one row

function batchFor(call: number): RawItemRow[] {
  return Array.from({ length: ROWS_PER_CALL }, (_, i) => row(`c${String(call)}-r${String(i)}`));
}

function row(id: string): RawItemRow {
  return {
    category: "meta-analysis",
    content_hash: "h",
    content_type: "deck_list",
    ingested_at: "2026-10-02T00:00:00.000Z",
    metadata: {},
    published_at: "2026-10-02T00:00:00.000Z",
    row_id: `r:${id}`,
    run_id: "run",
    source: "limitless",
    source_item_id: id,
    tags: [],
    title: `title ${id}`,
  };
}

describe("DML admission control", () => {
  it("keeps the DEPLOYED config inside BigQuery's per-table queue ceiling", () => {
    // The product must hold for the values actually deployed, not just for the
    // local default. At 5 x 3 = 15 this leaves headroom under the ceiling of 20.
    expect(INGEST_MAX_SCALE * DEPLOYED_DML_PERMITS).toBeLessThanOrEqual(
      BIGQUERY_QUEUED_DML_CEILING,
    );
    // Guard the zero-headroom regression: 5 x 4 = 20 sits exactly on the limit.
    expect(INGEST_MAX_SCALE * DEPLOYED_DML_PERMITS).toBeLessThan(
      BIGQUERY_QUEUED_DML_CEILING,
    );
  });

  it("keeps the local default inside the ceiling too", () => {
    // The in-code default is what runs when BQ_MAX_CONCURRENT_DML is unset
    // (local dev, scripts/*). 5 x 4 = 20 is exactly the ceiling, which is
    // legal but has no headroom, so it is asserted separately.
    expect(INGEST_MAX_SCALE * MAX_CONCURRENT_DML_PER_INSTANCE).toBeLessThanOrEqual(
      BIGQUERY_QUEUED_DML_CEILING,
    );
  });

  it("rejects a non-numeric or non-positive permit count", () => {
    expect(parseMaxConcurrentDml(undefined)).toBe(4);
    expect(parseMaxConcurrentDml("")).toBe(4);
    expect(parseMaxConcurrentDml("   ")).toBe(4);
    expect(parseMaxConcurrentDml("8")).toBe(8);
    expect(parseMaxConcurrentDml("4.7")).toBe(4);

    // NaN would make Effect's semaphore never block (every comparison against
    // NaN is false), re-opening the very ceiling this exists to enforce.
    expect(parseMaxConcurrentDml("abc")).toBeNull();
    expect(parseMaxConcurrentDml("NaN")).toBeNull();
    expect(parseMaxConcurrentDml("Infinity")).toBeNull();
    expect(parseMaxConcurrentDml("-Infinity")).toBeNull();

    // Zero or a negative value would make every write wait forever.
    expect(parseMaxConcurrentDml("0")).toBeNull();
    expect(parseMaxConcurrentDml("-1")).toBeNull();
  });

  it("caps real concurrent MERGE statements from the write path", async () => {
    let inFlight = 0;
    let peak = 0;
    const queries: string[] = [];

    const ingest = makeBigQueryIngest({
      fullTable: "`p.d.raw_items`",
      runStatement: async (query, items) => {
        queries.push(query);
        inFlight += 1;
        peak = Math.max(peak, inFlight);
        // Hold the statement open so overlap is observable.
        await delay(10);
        inFlight -= 1;
        return { insertedCount: items.length, mergedCount: items.length, updatedCount: 0 };
      },
      streamInsert: () => Promise.resolve(),
    });

    const callers = MAX_CONCURRENT_DML_PER_INSTANCE * 3;
    const results = await Effect.runPromise(
      Effect.all(
        Array.from({ length: callers }, (_, i) => ingest.mergeItems(batchFor(i), MERGE_KEYS)),
        { concurrency: "unbounded" },
      ),
    );

    expect(results).toHaveLength(callers);
    expect(queries).toHaveLength(callers);

    // The bound must actually be engaged: capped at the configured permits, and
    // above 1 so an accidentally-serialised writer is also caught.
    expect(peak).toBeLessThanOrEqual(MAX_CONCURRENT_DML_PER_INSTANCE);
    expect(peak).toBeGreaterThan(1);
  });

  it("holds a permit for the whole statement, retries included", async () => {
    // A permit released before the retry would let retries pile up outside the
    // bound, which is the failure mode admission control exists to prevent.
    let inFlight = 0;
    let peak = 0;
    let attempts = 0;

    const ingest = makeBigQueryIngest({
      fullTable: "`p.d.raw_items`",
      runStatement: async (_query, items) => {
        attempts += 1;
        inFlight += 1;
        peak = Math.max(peak, inFlight);
        await delay(5);
        inFlight -= 1;
        if (attempts === 1) {
          return Promise.reject(
            new Error("Could not serialize access to table due to concurrent update"),
          );
        }
        return { insertedCount: items.length, mergedCount: items.length, updatedCount: 0 };
      },
      streamInsert: () => Promise.resolve(),
    });

    await Effect.runPromise(ingest.mergeItems(batchFor(0), MERGE_KEYS));

    expect(attempts).toBe(2);
    expect(peak).toBe(1);
  });
});
