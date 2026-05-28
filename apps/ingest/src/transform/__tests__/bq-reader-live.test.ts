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

function mockBQLayer(rows: unknown[]) {
  return BigQueryClientTest({
    dataset: "test_dataset",
    // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- test mock: only query() used
    instance: { query: () => Promise.resolve([rows]) } as unknown as import("@google-cloud/bigquery").BigQuery,
    table: "raw_items",
  });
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
});
