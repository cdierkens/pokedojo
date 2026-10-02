import { describe, expect, it } from "vitest";

import {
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
 * These tests import the REAL constant and the REAL parser. An earlier version
 * asserted against its own local literals and a local copy of the parse logic,
 * so it would still have passed if either had regressed.
 */
const INGEST_MAX_SCALE = 5; // autoscaling.knative.dev/maxScale on pokedojo-ingest
const BIGQUERY_QUEUED_DML_CEILING = 20;

describe("DML admission control", () => {
  it("keeps total in-flight DML inside BigQuery's per-table queue ceiling", () => {
    // The REAL constant, not a local copy of it.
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

  // Coverage gap, deliberately recorded: there is no end-to-end test that
  // mergeItems actually caps concurrency. BigQueryClient is tagged as the full
  // BigQuery class (35+ members), so driving the real write path needs a partial
  // double, and this repo bans type assertions outside narrow test mocks. The
  // load-bearing invariant — one BigQueryIngest per process, so the bound is
  // shared across requests — is established by Layer.launch in main.ts and
  // documented in ADR 0010.
});