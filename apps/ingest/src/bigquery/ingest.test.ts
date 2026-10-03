import { Cause, Effect, Exit, Option, Schedule } from "effect";
import { describe, expect, it } from "vitest";

import type { AppendRowsFn, JsonRow } from "./ingest.js";
import type { RawItemRow } from "./schema.js";

import { BigQueryWriteError } from "./errors.js";
import { makeBigQueryIngest, withDisplayName } from "./ingest.js";

const row = (overrides: Partial<RawItemRow> = {}): RawItemRow => ({
  category: "news",
  content_hash: "h1",
  content_type: "article",
  ingested_at: "2020-01-01T00:00:00.000Z",
  metadata: { a: 1 },
  published_at: "2026-09-30T12:00:00.000Z",
  row_id: "pokebeach:1",
  run_id: "run-1",
  source: "pokebeach",
  source_item_id: "1",
  tags: ["x"],
  title: "Title",
  ...overrides,
});

const recorder = (fail: (attempt: number) => BigQueryWriteError | null = () => null) => {
  const calls: JsonRow[][] = [];
  const appendRows: AppendRowsFn = (rows) =>
    Effect.suspend(() => {
      calls.push([...rows]);
      const err = fail(calls.length);
      return err ? Effect.fail(err) : Effect.void;
    });
  return { appendRows, calls };
};

const clock = () => {
  let t = Date.parse("2026-10-03T00:00:00.000Z");
  return () => new Date(t++);
};

const noDelay = Schedule.recurs(3);

describe("makeBigQueryIngest.appendItems", () => {
  it("does nothing for an empty batch", async () => {
    const { appendRows, calls } = recorder();
    const ingest = makeBigQueryIngest({ appendRows, now: clock(), retrySchedule: noDelay });
    const result = await Effect.runPromise(ingest.appendItems([]));
    expect(result).toEqual({ appendedCount: 0, collapsedCount: 0 });
    expect(calls).toHaveLength(0);
  });

  it("shapes rows for the Storage Write API and stamps ingested_at at append time", async () => {
    const { appendRows, calls } = recorder();
    const ingest = makeBigQueryIngest({ appendRows, now: clock(), retrySchedule: noDelay });
    await Effect.runPromise(ingest.appendItems([row(), row({ metadata: null, published_at: null, source_item_id: "2" })]));

    expect(calls).toHaveLength(1);
    const [first, second] = calls[0] ?? [];
    expect(first).toEqual({
      category: "news",
      content_hash: "h1",
      content_type: "article",
      ingested_at: new Date("2026-10-03T00:00:00.000Z"),
      metadata: JSON.stringify({ a: 1 }),
      published_at: new Date("2026-09-30T12:00:00.000Z"),
      row_id: "pokebeach:1",
      run_id: "run-1",
      source: "pokebeach",
      source_item_id: "1",
      tags: ["x"],
      title: "Title",
    });
    expect(second?.metadata).toBeNull();
    expect(second?.published_at).toBeNull();
  });

  it("collapses repeated identities in one call, last observation wins", async () => {
    const { appendRows, calls } = recorder();
    const ingest = makeBigQueryIngest({ appendRows, now: clock(), retrySchedule: noDelay });
    const result = await Effect.runPromise(
      ingest.appendItems([
        row({ title: "old" }),
        row({ content_type: "transcript", title: "other type" }),
        row({ title: "new" }),
      ]),
    );
    expect(result).toEqual({ appendedCount: 2, collapsedCount: 1 });
    expect(calls[0]?.map((r) => r.title).sort()).toEqual(["new", "other type"]);
  });

  it("splits a large batch into requests under the byte budget", async () => {
    const { appendRows, calls } = recorder();
    const big = "x".repeat(4000);
    const rows = Array.from({ length: 10 }, (_, i) => row({ metadata: { big }, source_item_id: String(i) }));
    const ingest = makeBigQueryIngest({ appendRows, maxRequestBytes: 10_000, now: clock(), retrySchedule: noDelay });
    const result = await Effect.runPromise(ingest.appendItems(rows));
    expect(result.appendedCount).toBe(10);
    expect(calls.length).toBeGreaterThan(1);
    for (const call of calls) {
      expect(JSON.stringify(call).length).toBeLessThanOrEqual(10_000);
    }
    expect(calls.flat()).toHaveLength(10);
  });

  it("budgets requests in UTF-8 bytes, so multi-byte text cannot overflow the cap", async () => {
    const { appendRows, calls } = recorder();
    // 3 UTF-8 bytes per char: ~4.5 KB per row by bytes, ~1.5 K by string length.
    const jp = "ポ".repeat(1500);
    const rows = Array.from({ length: 10 }, (_, i) => row({ metadata: { jp }, source_item_id: String(i) }));
    const ingest = makeBigQueryIngest({ appendRows, maxRequestBytes: 10_000, now: clock(), retrySchedule: noDelay });
    await Effect.runPromise(ingest.appendItems(rows));
    expect(calls.flat()).toHaveLength(10);
    for (const call of calls) {
      expect(Buffer.byteLength(JSON.stringify(call), "utf8")).toBeLessThanOrEqual(10_000);
    }
  });

  it("fails a row larger than the request budget without retrying or writing anything", async () => {
    const { appendRows, calls } = recorder();
    const ingest = makeBigQueryIngest({ appendRows, maxRequestBytes: 10_000, now: clock(), retrySchedule: noDelay });
    const exit = await Effect.runPromiseExit(
      ingest.appendItems([row({ source_item_id: "ok" }), row({ metadata: { big: "x".repeat(20_000) }, row_id: "huge", source_item_id: "huge" })]),
    );
    expect(calls).toHaveLength(0);
    expect(exit).toMatchObject({ _tag: "Failure" });
    const error = Exit.isFailure(exit) ? Cause.failureOption(exit.cause) : Option.none();
    expect(Option.getOrUndefined(error)).toMatchObject({ details: [{ row_id: "huge" }], retryable: false });
  });

  it("stamps strictly increasing ingested_at even when the clock does not advance", async () => {
    const { appendRows, calls } = recorder();
    const frozen = () => new Date("2026-10-03T00:00:00.000Z");
    const ingest = makeBigQueryIngest({ appendRows, now: frozen, retrySchedule: noDelay });
    await Effect.runPromise(ingest.appendItems([row()]));
    await Effect.runPromise(ingest.appendItems([row()]));
    const [a, b] = calls.map((c) => c[0]?.ingested_at.getTime() ?? 0);
    expect(b).toBeGreaterThan(a ?? Infinity);
  });

  it("retries a retryable failure with a fresh ingested_at so the retry supersedes any partial write", async () => {
    const { appendRows, calls } = recorder((n) =>
      n === 1 ? new BigQueryWriteError({ message: "connection reset", retryable: true }) : null,
    );
    const ingest = makeBigQueryIngest({ appendRows, now: clock(), retrySchedule: noDelay });
    await Effect.runPromise(ingest.appendItems([row()]));
    expect(calls).toHaveLength(2);
    const firstStamp = calls[0]?.[0]?.ingested_at;
    const secondStamp = calls[1]?.[0]?.ingested_at;
    expect(firstStamp).toBeInstanceOf(Date);
    expect(secondStamp).toBeInstanceOf(Date);
    expect(Number(secondStamp)).toBeGreaterThan(Number(firstStamp));
  });

  it("does not retry row-level rejections", async () => {
    const { appendRows, calls } = recorder(() =>
      new BigQueryWriteError({ message: "row 0: bad value", retryable: false }),
    );
    const ingest = makeBigQueryIngest({ appendRows, now: clock(), retrySchedule: noDelay });
    const exit = await Effect.runPromise(Effect.exit(ingest.appendItems([row()])));
    expect(exit._tag).toBe("Failure");
    expect(calls).toHaveLength(1);
  });

  it("gives up after the retry budget", async () => {
    const { appendRows, calls } = recorder(() =>
      new BigQueryWriteError({ message: "unavailable", retryable: true }),
    );
    const ingest = makeBigQueryIngest({ appendRows, now: clock(), retrySchedule: Schedule.recurs(2) });
    const exit = await Effect.runPromise(Effect.exit(ingest.appendItems([row()])));
    expect(exit._tag).toBe("Failure");
    expect(calls).toHaveLength(3);
  });
});

describe("withDisplayName", () => {
  it("injects sourceDisplayName into every appended row", async () => {
    const { appendRows, calls } = recorder();
    const ingest = withDisplayName(
      makeBigQueryIngest({ appendRows, now: clock(), retrySchedule: noDelay }),
      "PokéBeach",
    );
    await Effect.runPromise(ingest.appendItems([row()]));
    expect(JSON.parse(String(calls[0]?.[0]?.metadata))).toEqual({ a: 1, sourceDisplayName: "PokéBeach" });
  });
});
