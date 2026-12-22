import type { BigQuery } from "@google-cloud/bigquery";

import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import type { BigQueryClient } from "./client.js";

import { readLatestRawItems, toLatestRawItemsQuery } from "./reader.js";

const row = {
  category: "news",
  content_hash: "h1",
  content_type: "article",
  ingested_at: { value: "2026-10-01T00:00:00.000Z" },
  metadata: { url: "https://example.com" },
  published_at: null,
  row_id: "pokebeach:a1",
  run_id: "run-1",
  source: "pokebeach",
  source_item_id: "a1",
  tags: [],
  title: "Article",
};

interface Captured {
  params?: Record<string, unknown>;
  query?: string;
}

function clientReturning(result: Promise<unknown[]>, captured: Captured = {}): BigQueryClient {
  const instance = {
    query: (opts: { params: Record<string, unknown>; query: string }) => {
      captured.params = opts.params;
      captured.query = opts.query;
      return result.then((rows) => [rows]);
    },
  };
  // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- test mock: only query() is used
  return { dataset: "ds", instance: instance as unknown as BigQuery, table: "tbl" };
}

const normalize = (sql: string | undefined) => (sql ?? "").replace(/\s+/g, " ");

describe("readLatestRawItems", () => {
  it("selects from the deduplicated relation and applies where after dedupe", async () => {
    const captured: Captured = {};
    const rows = await Effect.runPromise(
      readLatestRawItems(clientReturning(Promise.resolve([row]), captured), {
        params: { cat: "news" },
        slice: { sources: ["pokebeach"] },
        where: ["category = @cat"],
      }),
    );

    const sql = normalize(captured.query);
    expect(sql).toMatch(/QUALIFY ROW_NUMBER\(\) OVER .*\) = 1 \) WHERE category = @cat ORDER BY ingested_at DESC LIMIT @limit/);
    expect(captured.params).toEqual({ cat: "news", limit: 1000, ri_sources: ["pokebeach"] });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.ingested_at).toBe("2026-10-01T00:00:00.000Z");
  });

  it("orders by published_at when asked", async () => {
    const captured: Captured = {};
    await Effect.runPromise(
      readLatestRawItems(clientReturning(Promise.resolve([]), captured), { limit: 5, orderBy: "published_at" }),
    );
    expect(normalize(captured.query)).toContain("WHERE TRUE ORDER BY COALESCE(published_at, ingested_at) DESC LIMIT @limit");
    expect(captured.params?.limit).toBe(5);
  });

  it("fails with BigQueryReadError when the query rejects", async () => {
    const error = await Effect.runPromise(
      Effect.flip(readLatestRawItems(clientReturning(Promise.reject(new Error("boom"))), {})),
    );
    expect(error._tag).toBe("BigQueryReadError");
    expect(error.message).toContain("boom");
  });

  it("fails with BigQueryDecodeError on a row that does not match the schema", async () => {
    const error = await Effect.runPromise(
      Effect.flip(readLatestRawItems(clientReturning(Promise.resolve([{ ...row, source: "not-a-source" }])), {})),
    );
    expect(error._tag).toBe("BigQueryDecodeError");
  });
});

describe("toLatestRawItemsQuery", () => {
  it("keeps identity and ingested_at bounds in the slice and everything else post-dedupe", () => {
    const since = new Date("2026-09-01T00:00:00Z");
    const until = new Date("2026-10-01T00:00:00Z");
    const query = toLatestRawItemsQuery({
      category: "news",
      includeContentTypes: ["article"],
      limit: 50,
      publishedSince: since,
      publishedUntil: until,
      since,
      source: "pokebeach",
      until,
    });

    expect(query.slice).toEqual({
      contentTypes: ["article"],
      ingestedBefore: until,
      ingestedSince: since,
      sources: ["pokebeach"],
    });
    expect(query.where).toEqual([
      "COALESCE(published_at, ingested_at) >= @publishedSince",
      "COALESCE(published_at, ingested_at) < @publishedUntil",
      "category = @category",
    ]);
    expect(query.params).toEqual({
      category: "news",
      publishedSince: since.toISOString(),
      publishedUntil: until.toISOString(),
    });
    expect(query.limit).toBe(50);
  });

  it("treats an empty includeContentTypes as no filter, as before", () => {
    expect(toLatestRawItemsQuery({ includeContentTypes: [] }).slice?.contentTypes).toBeUndefined();
  });
});
