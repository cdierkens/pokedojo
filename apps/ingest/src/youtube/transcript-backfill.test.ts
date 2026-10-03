import type { BigQuery } from "@google-cloud/bigquery";

import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import type { RawItemRow } from "../bigquery/schema.js";

import { BigQueryClientTest } from "../bigquery/client.js";
import { discoverMissingTranscripts, UNAVAILABLE_SENTINEL, withTranscript } from "./transcript-backfill.js";

const row: RawItemRow = {
  category: "community",
  content_hash: "h1",
  content_type: "vod_transcript",
  ingested_at: "2026-10-01T00:00:00.000Z",
  metadata: { channel: "Ex", transcript_text: null },
  published_at: null,
  row_id: "youtube:vod:vid1",
  run_id: "run-1",
  source: "youtube",
  source_item_id: "vid1",
  tags: ["tcg"],
  title: "Match",
};

const entries = [
  { duration: 1000, lang: "en", offset: 0, text: "Turn one" },
  { duration: 1000, lang: "en", offset: 1000, text: "attach energy" },
];

describe("withTranscript", () => {
  it("keeps identity and existing metadata, adds the transcript, and stamps the backfill run", () => {
    const out = withTranscript(row, entries, "backfill-1");
    expect(out).toMatchObject({
      content_type: row.content_type,
      row_id: row.row_id,
      run_id: "backfill-1",
      source: row.source,
      source_item_id: row.source_item_id,
    });
    expect(out.metadata).toEqual({
      channel: "Ex",
      transcript_entries: entries,
      transcript_text: "Turn one attach energy",
    });
  });

  it("parses metadata that BigQuery returned as a JSON string instead of re-encoding it", () => {
    const out = withTranscript({ ...row, metadata: JSON.stringify({ channel: "Ex" }) }, entries, "r");
    expect(out.metadata).toMatchObject({ channel: "Ex", transcript_text: "Turn one attach energy" });
  });

  it("marks an unavailable transcript with the sentinel so it is not rediscovered", () => {
    const out = withTranscript(row, null, "r");
    expect(out.metadata).toEqual({ channel: "Ex", transcript_entries: null, transcript_text: UNAVAILABLE_SENTINEL });
  });

  it("starts from empty metadata when the stored value is not an object", () => {
    const out = withTranscript({ ...row, metadata: null }, null, "r");
    expect(out.metadata).toEqual({ transcript_entries: null, transcript_text: UNAVAILABLE_SENTINEL });
  });
});

describe("discoverMissingTranscripts", () => {
  it("reads the latest YouTube rows and filters missing transcripts after dedupe", async () => {
    const captured: { params?: Record<string, unknown>; query?: string } = {};
    const instance = {
      query: (opts: { params: Record<string, unknown>; query: string }) => {
        captured.params = opts.params;
        captured.query = opts.query;
        return Promise.resolve([[{ ...row, ingested_at: { value: row.ingested_at } }]]);
      },
    };
    const rows = await Effect.runPromise(
      discoverMissingTranscripts({ limit: 10 }).pipe(
        // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- test mock: only query() is used
        Effect.provide(BigQueryClientTest({ instance: instance as unknown as BigQuery })),
      ),
    );

    const sql = (captured.query ?? "").replace(/\s+/g, " ");
    // The transcript filter must sit outside the dedupe, or an older row without a
    // transcript would be rediscovered after a newer one gained it.
    expect(sql).toMatch(/QUALIFY ROW_NUMBER\(\).*\) = 1 \) WHERE JSON_VALUE\(metadata, '\$\.transcript_text'\) IS NULL/);
    expect(captured.params).toMatchObject({ limit: 10, ri_sources: ["youtube"] });
    expect(rows.map((r) => r.source_item_id)).toEqual(["vid1"]);
  });
});
