import { Effect, Layer } from "effect";
import { describe, expect, it } from "vitest";

import type { Pipeline } from "../types.js";

import { BigQueryClientTest } from "../../bigquery/client.js";
import { TransformerBQReaderLive } from "../bq-reader-live.js";
import { TransformerBQReader } from "../transformer-runner.js";

/** Simulates BQ SDK BigQueryTimestamp object */
function bqTimestamp(value: string) {
  return { value };
}

const validRow = {
  category: "strategy",
  content_hash: "abc123",
  content_type: "vod_transcript",
  ingested_at: "2026-05-28T01:40:51.172Z",
  metadata: { transcript_text: "Turn 1..." },
  published_at: "2026-05-27T00:00:00Z",
  row_id: "row-1",
  run_id: "run-1",
  source: "youtube",
  source_item_id: "vid-1",
  tags: ["tcg"],
  title: "Test Match",
};

const makePipeline = (): Pipeline => ({
  description: "test",
  inputQuery: () => ({ contentType: "vod_transcript", source: "youtube" }),
  name: "test-pipeline",
  passes: [],
});

interface CapturedQuery {
  params?: Record<string, unknown>;
  query?: string;
}

function mockBQLayer(rows: unknown[], captured: CapturedQuery = {}) {
  return BigQueryClientTest({
    dataset: "test_dataset",
    // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- test mock: only query() used
    instance: {
      query: (opts: { params: Record<string, unknown>; query: string }) => {
        captured.params = opts.params;
        captured.query = opts.query;
        return Promise.resolve([rows]);
      },
    } as unknown as import("@google-cloud/bigquery").BigQuery,
    table: "raw_items",
  });
}

async function runQuery(pipeline: Pipeline, since: null | string = null): Promise<CapturedQuery> {
  const captured: CapturedQuery = {};
  const layer = Layer.provide(TransformerBQReaderLive, mockBQLayer([validRow], captured));
  await Effect.runPromise(
    Effect.gen(function* () {
      const reader = yield* TransformerBQReader;
      return yield* reader.queryForPipeline(pipeline, {}, since);
    }).pipe(Effect.provide(layer)),
  );
  return captured;
}

describe("TransformerBQReaderLive", () => {
  it("decodes rows with BigQueryTimestamp objects for timestamp fields", async () => {
    const rowWithTimestamps = {
      ...validRow,
      ingested_at: bqTimestamp("2026-05-28T01:40:51.172Z"),
      published_at: bqTimestamp("2026-05-27T00:00:00Z"),
    };

    const layer = Layer.provide(TransformerBQReaderLive, mockBQLayer([rowWithTimestamps]));

    const result = await Effect.runPromise(
      Effect.gen(function* () {
        const reader = yield* TransformerBQReader;
        return yield* reader.queryForPipeline(makePipeline(), {}, null);
      }).pipe(Effect.provide(layer)),
    );

    expect(result).toHaveLength(1);
    expect(result[0].ingested_at).toBe("2026-05-28T01:40:51.172Z");
    expect(result[0].published_at).toBe("2026-05-27T00:00:00Z");
  });

  it("decodes rows with plain string timestamps (no conversion needed)", async () => {
    const layer = Layer.provide(TransformerBQReaderLive, mockBQLayer([validRow]));

    const result = await Effect.runPromise(
      Effect.gen(function* () {
        const reader = yield* TransformerBQReader;
        return yield* reader.queryForPipeline(makePipeline(), {}, null);
      }).pipe(Effect.provide(layer)),
    );

    expect(result).toHaveLength(1);
    expect(result[0].ingested_at).toBe("2026-05-28T01:40:51.172Z");
  });

  it("filters on ingested_at when a watermark is provided", async () => {
    const { params, query } = await runQuery(makePipeline(), "2026-05-20T00:00:00Z");

    expect(query).toContain("ingested_at > @since");
    expect(params?.since).toBe("2026-05-20T00:00:00Z");
  });

  it("filters on published_at (falling back to ingested_at) when publishedSince is set", async () => {
    const pipeline: Pipeline = {
      ...makePipeline(),
      inputQuery: () => ({ publishedSince: "2026-05-21T00:00:00Z" }),
    };

    const { params, query } = await runQuery(pipeline);

    expect(query).toContain("COALESCE(published_at, ingested_at) >= @publishedSince");
    expect(query).not.toContain("@since");
    expect(params?.publishedSince).toBe("2026-05-21T00:00:00Z");
  });

  it("dedups by source_item_id when dedupBySourceItem is set", async () => {
    const pipeline: Pipeline = {
      ...makePipeline(),
      inputQuery: () => ({ dedupBySourceItem: true }),
    };

    const { query } = await runQuery(pipeline);

    expect(query).toContain("ROW_NUMBER() OVER (PARTITION BY source_item_id ORDER BY ingested_at DESC)");
    expect(query).toContain("WHERE rn = 1");
  });

  it("does not dedup by default", async () => {
    const { query } = await runQuery(makePipeline());

    expect(query).not.toContain("ROW_NUMBER()");
  });

  it("passes the pipeline limit through (default 100)", async () => {
    const defaulted = await runQuery(makePipeline());
    expect(defaulted.params?.limit).toBe(100);

    const pipeline: Pipeline = { ...makePipeline(), inputQuery: () => ({ limit: 1000 }) };
    const explicit = await runQuery(pipeline);
    expect(explicit.params?.limit).toBe(1000);
  });

  it("filters on an includeContentTypes allowlist", async () => {
    const pipeline: Pipeline = {
      ...makePipeline(),
      inputQuery: () => ({ includeContentTypes: ["article", "post"] }),
    };

    const { params, query } = await runQuery(pipeline);

    expect(query).toContain("content_type IN UNNEST(@includeContentTypes)");
    expect(params?.includeContentTypes).toEqual(["article", "post"]);
  });
});
