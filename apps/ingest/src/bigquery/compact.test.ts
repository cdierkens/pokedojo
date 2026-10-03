import { Effect, Exit } from "effect";
import { describe, expect, it } from "vitest";

import { type CompactionDeps, compactRawItems, REPORT_SETTLE_MS } from "./compact.js";
import { BigQueryReadError, BigQueryWriteError } from "./errors.js";
import { compactRawItemsStatement } from "./raw-items.js";

const table = { dataset: "ds", projectId: "proj", table: "tbl" };
const NOW = new Date("2026-10-03T03:00:00.000Z");

function fakeDeps(report: unknown[], overrides: Partial<CompactionDeps> = {}) {
  const calls: { dml: string[]; queries: { params: Record<string, unknown>; sql: string }[] } = { dml: [], queries: [] };
  const deps: CompactionDeps = {
    now: () => NOW,
    runDml: (sql) => Effect.sync(() => {
      calls.dml.push(sql);
      return 42;
    }),
    runQuery: (q) => Effect.sync(() => {
      calls.queries.push(q);
      return report;
    }),
    ...overrides,
  };
  return { calls, deps };
}

describe("compactRawItems", () => {
  it("runs the compaction DELETE, then reports duplicates as of the start time minus the settle window", async () => {
    const { calls, deps } = fakeDeps([{ distinct_identities: 100, superseded_rows: 0, total_rows: 100 }]);

    const result = await Effect.runPromise(compactRawItems(table, deps));

    expect(calls.dml).toEqual([compactRawItemsStatement(table)]);
    expect(calls.queries).toHaveLength(1);
    expect(calls.queries[0].params).toEqual({ asOf: new Date(NOW.getTime() - REPORT_SETTLE_MS).toISOString() });
    expect(result).toEqual({ deletedRows: 42, distinctIdentities: 100, duplicatesRemaining: 0, exactTwinRows: 0, totalRows: 100 });
  });

  it("reports leftover superseded rows instead of hiding them", async () => {
    const { deps } = fakeDeps([{ distinct_identities: "90", superseded_rows: "10", total_rows: "100" }]);

    const result = await Effect.runPromise(compactRawItems(table, deps));

    expect(result.duplicatesRemaining).toBe(10);
    expect(result.exactTwinRows).toBe(0);
  });

  it("does not treat exact twins as a failed compaction", async () => {
    const { deps } = fakeDeps([{ distinct_identities: 98, superseded_rows: 0, total_rows: 100 }]);

    const result = await Effect.runPromise(compactRawItems(table, deps));

    expect(result.duplicatesRemaining).toBe(0);
    expect(result.exactTwinRows).toBe(2);
  });

  it("does not run the report when the DELETE fails", async () => {
    const { calls, deps } = fakeDeps([], {
      runDml: () => Effect.fail(new BigQueryWriteError({ message: "boom" })),
    });

    const exit = await Effect.runPromiseExit(compactRawItems(table, deps));

    expect(Exit.isFailure(exit)).toBe(true);
    expect(calls.queries).toHaveLength(0);
  });

  it("fails when the report row cannot be decoded", async () => {
    const { deps } = fakeDeps([{ nope: true }]);

    const exit = await Effect.runPromiseExit(compactRawItems(table, deps));

    expect(Exit.isFailure(exit)).toBe(true);
  });

  it("propagates report query failures", async () => {
    const { deps } = fakeDeps([], {
      runQuery: () => Effect.fail(new BigQueryReadError({ message: "nope" })),
    });

    const exit = await Effect.runPromiseExit(compactRawItems(table, deps));

    expect(Exit.isFailure(exit)).toBe(true);
  });
});
