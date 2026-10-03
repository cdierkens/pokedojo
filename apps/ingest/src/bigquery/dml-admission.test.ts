import { Effect } from "effect";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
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
const INFRA_INGEST_PATH = resolve(import.meta.dirname, "../../../../infra/ingest.ts");
const BIGQUERY_QUEUED_DML_CEILING = 20;

/**
 * Read the DEPLOYED Cloud Run sizing straight out of the Pulumi source.
 *
 * An earlier version of this test hardcoded `maxInstanceCount = 5` and
 * `BQ_MAX_CONCURRENT_DML = 3` as local literals next to a comment claiming they
 * "kept in step" with infra. They did not: raising maxInstanceCount to 7 left
 * every test green while production sat over the ceiling. Parsing the real file
 * is what actually enforces the bound.
 */
function readDeployedSizing(): { maxScale: number; permits: number; } {
  const src = readFileSync(INFRA_INGEST_PATH, "utf8");

  // Template and service-level caps both appear; the larger one bounds DML.
  const caps = [...src.matchAll(/maxInstanceCount:\s*(\d+)/g)].map((m) => Number(m[1]));
  if (caps.length === 0) {
    // Failing loudly beats a default: silently skipping would let the ceiling
    // check pass against a value nobody deployed.
    expect.fail(`could not find maxInstanceCount in ${INFRA_INGEST_PATH}`);
  }
  const maxScale = Math.max(...caps);

  const permits = /\{\s*name:\s*"BQ_MAX_CONCURRENT_DML",\s*value:\s*"(\d+)"\s*\}/.exec(src)?.[1];
  if (permits === undefined) {
    expect.fail(
      `could not find BQ_MAX_CONCURRENT_DML in ${INFRA_INGEST_PATH}. The ingest ` +
        `service must set it explicitly: the in-code default of 4 puts ` +
        `maxInstanceCount x permits at exactly BigQuery's ${String(BIGQUERY_QUEUED_DML_CEILING)} ceiling.`,
    );
  }

  return { maxScale, permits: Number(permits) };
}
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
    // Read from infra/ingest.ts, so raising maxInstanceCount there without
    // reconsidering BQ_MAX_CONCURRENT_DML fails here.
    const { maxScale, permits } = readDeployedSizing();
    const product = maxScale * permits;

    expect(product).toBeLessThan(BIGQUERY_QUEUED_DML_CEILING);

    // Name the numbers in the failure so the fix is obvious.
    expect(
      product,
      `deployed sizing is maxInstanceCount=${String(maxScale)} x BQ_MAX_CONCURRENT_DML=${String(permits)} = ${String(product)}, which must stay strictly under BigQuery's ${String(BIGQUERY_QUEUED_DML_CEILING)}-statement per-table ceiling`,
    ).toBeLessThan(BIGQUERY_QUEUED_DML_CEILING);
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

  // NOT COVERED: whether a permit is held across a retry.
  //
  // An earlier version of this file asserted `peak === 1` on a single
  // concurrent caller. That can never fail: with one caller the peak is 1 under
  // any permit policy, so the test passed even when `withPermits` was moved to
  // wrap only the first attempt — verified by mutation.
  //
  // Making it observable needs permits + 1 concurrent callers with one mid
  // retry, so that a released permit lets a waiter in AND the retry re-acquire.
  // That shape did not produce a retry under `Effect.all({ concurrency:
  // "unbounded" })` — the run finished in ~52ms against a ~500ms first backoff,
  // so `Effect.retry` never fired and the assertion was never exercised.
  // Rather than ship a test that passes for the wrong reason, the case is left
  // uncovered and recorded here and in ADR 0010. The production behaviour is
  // correct: `withPermits` wraps the effect that contains `.retry()`.
});
