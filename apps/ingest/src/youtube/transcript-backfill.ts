/**
 * Transcript backfill helpers (`pnpm ops transcripts`).
 *
 * `raw_items` is append-only: a backfilled transcript is written as a new copy
 * of the latest row, which supersedes the old one on read and in compaction.
 */
import { Effect, Schema } from "effect";

import type { RawItemRow } from "../bigquery/schema.js";
import type { TranscriptEntry } from "./transcript.js";

import { BigQueryClient } from "../bigquery/client.js";
import { readLatestRawItems } from "../bigquery/reader.js";
import { flattenTranscript } from "./transcript.js";
export { BigQueryDecodeError, BigQueryReadError } from "../bigquery/errors.js";

export const UNAVAILABLE_SENTINEL = "__unavailable__";

export interface BackfillSummary {
  readonly errors: readonly { error: string; videoId: string; }[];
  readonly fetched: number;
  readonly total: number;
  readonly unavailable: number;
}

/** Latest YouTube rows whose transcript_text is null, newest first. */
export const discoverMissingTranscripts = (opts?: { limit?: number }) =>
  Effect.flatMap(BigQueryClient, (client) =>
    readLatestRawItems(client, {
      limit: opts?.limit ?? 100_000,
      slice: { sources: ["youtube"] },
      where: ["JSON_VALUE(metadata, '$.transcript_text') IS NULL"],
    }),
  );

const MetadataObject = Schema.Record({ key: Schema.String, value: Schema.Unknown });
const decodeMetadata = Schema.decodeUnknownOption(Schema.Union(MetadataObject, Schema.parseJson(MetadataObject)));

/** Copy of `row` carrying the transcript (or the unavailable sentinel when `entries` is null). */
export function withTranscript(
  row: RawItemRow,
  entries: null | readonly TranscriptEntry[],
  runId: string,
): RawItemRow {
  const metadata = decodeMetadata(row.metadata).pipe((o) => (o._tag === "Some" ? o.value : {}));
  return {
    ...row,
    metadata: {
      ...metadata,
      transcript_entries: entries === null ? null : entries,
      transcript_text: entries === null ? UNAVAILABLE_SENTINEL : flattenTranscript(entries),
    },
    run_id: runId,
  };
}
