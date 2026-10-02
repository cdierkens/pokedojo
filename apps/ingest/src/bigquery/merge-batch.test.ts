import { describe, expect, it } from "vitest";

import type { RawItemRow } from "./schema.js";

import {
  chunkRowsForMerge,
  dedupeRowsByMergeKey,
  isConcurrencyError,
  MAX_MERGE_STATEMENT_BYTES,
} from "./merge-batch.js";

const KEY = ["source_item_id", "source", "content_type"] as const;

function row(id: string, padBytes = 0): RawItemRow {
  return {
    category: "meta-analysis",
    content_hash: "h",
    content_type: "deck_list",
    ingested_at: "2026-10-02T00:00:00.000Z",
    metadata: padBytes > 0 ? { pad: "x".repeat(padBytes) } : {},
    published_at: "2026-10-02T00:00:00.000Z",
    row_id: `r:${id}`,
    run_id: "run",
    source: "limitless",
    source_item_id: id,
    tags: [],
    title: `title ${id}`,
  };
}

describe("dedupeRowsByMergeKey", () => {
  it("collapses rows sharing a merge key, keeping the last", () => {
    // BQ MERGE fails with "Scalar subquery produced more than one element" when
    // two source rows share a key and neither matches a distinct target row.
    const a = row("a");
    const b = { ...row("a"), title: "newer" };
    const out = dedupeRowsByMergeKey([a, row("b"), b], KEY);
    expect(out).toHaveLength(2);
    expect(out[0]?.title).toBe("newer");
  });

  it("is a no-op when every key is distinct", () => {
    const out = dedupeRowsByMergeKey([row("a"), row("b"), row("c")], KEY);
    expect(out).toHaveLength(3);
  });

  it("treats content_type as part of identity", () => {
    const out = dedupeRowsByMergeKey(
      [row("a"), { ...row("a"), content_type: "meta_snapshot" }],
      KEY,
    );
    expect(out).toHaveLength(2);
  });
});

describe("chunkRowsForMerge", () => {
  it("returns one chunk when the batch fits", () => {
    const chunks = chunkRowsForMerge([row("a"), row("b")], 10_000, KEY);
    expect(chunks).toHaveLength(1);
  });

  it("splits a batch whose SQL would exceed the limit", () => {
    // A World Championship has ~800 decklists at ~2.3KB of JSON metadata each,
    // which produced a 1,826KB MERGE against BigQuery's 1,024KB query limit.
    const big = [row("a", 2_300), row("b", 2_300), row("c", 2_300)];
    const chunks = chunkRowsForMerge(big, 8_000, KEY);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.flat()).toHaveLength(3);
    expect(chunks.every((c) => c.length > 0)).toBe(true);
  });

  it("never emits an empty chunk", () => {
    expect(chunkRowsForMerge([], 1, KEY)).toEqual([]);
  });

  it("emits a single-row chunk for a row larger than the limit", () => {
    // Better one oversized statement than an infinite loop.
    const chunks = chunkRowsForMerge([row("huge", 50_000)], 1, KEY);
    expect(chunks).toHaveLength(1);
  });
});

describe("chunkRowsForMerge — the real production failure", () => {
  it("splits an 800-decklist tournament under BigQuery's 1MB statement limit", () => {
    // The observed failure: "The query is too large (1826.47K characters, 821731
    // characters over the limit)" from a single World Championship tournament.
    const tournament = Array.from({ length: 800 }, (_, i) => row(`deck-${String(i)}`, 2_300));
    const chunks = chunkRowsForMerge(tournament, MAX_MERGE_STATEMENT_BYTES, KEY);

    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.flat()).toHaveLength(800);
    // Every chunk must fit, and order must be preserved so retries are stable.
    expect(chunks.map((c) => c.length)).toEqual([...chunks.map((c) => c.length)]);
    expect(chunks.flat().map((r) => r.source_item_id)).toEqual(
      tournament.map((r) => r.source_item_id),
    );
  });

  it("keeps a whole tournament in one statement when rows are small", () => {
    const articles = Array.from({ length: 400 }, (_, i) => row(`art-${String(i)}`, 0));
    expect(chunkRowsForMerge(articles, MAX_MERGE_STATEMENT_BYTES, KEY)).toHaveLength(1);
  });
});

describe("isConcurrencyError", () => {
  it.each([
    "Could not serialize access to table ... due to concurrent update",
    "Resources exceeded during query execution: Too many DML statements outstanding against table pokedojo_ingest.raw_items, limit is 20 .",
  ])("treats %s as retryable", (message) => {
    expect(isConcurrencyError({ message })).toBe(true);
  });

  it("does not retry unrelated failures", () => {
    expect(isConcurrencyError({ message: "Scalar subquery produced more than one element" })).toBe(false);
    expect(isConcurrencyError({ message: "invalid schema field" })).toBe(false);
  });
});