/**
 * BigQuery helpers for transcript backfill.
 *
 * Discovers YouTube VOD rows with missing transcripts and writes
 * fetched transcripts back via single-row UPDATE.
 */
import { BigQuery } from "@google-cloud/bigquery";

import type { TranscriptEntry } from "../../apps/ingest/src/youtube/transcript.js";

import { flattenTranscript } from "../../apps/ingest/src/youtube/transcript.js";

const DATASET = process.env.BIGQUERY_DATASET ?? "pokedojo_ingest";
const TABLE = process.env.BIGQUERY_TABLE ?? "raw_items";

export const UNAVAILABLE_SENTINEL = "__unavailable__";

export interface BackfillSummary {
  readonly errors: readonly { error: string; videoId: string; }[];
  readonly fetched: number;
  readonly total: number;
  readonly unavailable: number;
}

export interface TranscriptCandidate {
  readonly sourceItemId: string;
  readonly title: string;
}

/**
 * Discover YouTube VOD rows where transcript_text is null.
 * Returns video IDs and titles for fetching.
 */
export async function discoverMissingTranscripts(
  opts?: { limit?: number },
): Promise<readonly TranscriptCandidate[]> {
  const bq = new BigQuery();
  const limit = opts?.limit;
  const limitClause = limit != null ? `LIMIT ${limit}` : "";

  const sql = `
    SELECT
      source_item_id,
      ANY_VALUE(title) AS title,
      MAX(ingested_at) AS latest_ingested
    FROM \`${DATASET}.${TABLE}\`
    WHERE source = 'youtube'
      AND JSON_VALUE(metadata, '$.transcript_text') IS NULL
    GROUP BY source_item_id
    ORDER BY latest_ingested DESC
    ${limitClause}
  `;

  const [rows] = await bq.query({ query: sql });
  const candidates: TranscriptCandidate[] = [];

  for (const raw of rows) {
    if (typeof raw !== "object" || raw === null) continue;
    const row: Record<string, unknown> = { ...raw };
    const sourceItemId =
      typeof row.source_item_id === "string" ? row.source_item_id : null;
    const title = typeof row.title === "string" ? row.title : "";
    if (sourceItemId === null) continue;
    candidates.push({ sourceItemId, title });
  }

  return candidates;
}

/**
 * Write a transcript (or sentinel) back to BigQuery for a single video.
 * Updates both transcript_text (flat) and transcript_entries (structured).
 */
export async function updateTranscript(
  videoId: string,
  entries: null | readonly TranscriptEntry[],
): Promise<void> {
  const bq = new BigQuery();

  if (entries === null) {
    const sql = `
      UPDATE \`${DATASET}.${TABLE}\`
      SET metadata = JSON_SET(
        IFNULL(metadata, PARSE_JSON('{}')),
        '$.transcript_text', @transcript,
        '$.transcript_entries', NULL
      )
      WHERE source = 'youtube'
        AND source_item_id = @videoId
    `;
    await bq.query({ params: { transcript: UNAVAILABLE_SENTINEL, videoId }, query: sql });
    return;
  }

  const flatText = flattenTranscript(entries);
  const entriesJson = JSON.stringify(entries);

  const sql = `
    UPDATE \`${DATASET}.${TABLE}\`
    SET metadata = JSON_SET(
      JSON_SET(
        IFNULL(metadata, PARSE_JSON('{}')),
        '$.transcript_text', @flatText
      ),
      '$.transcript_entries', PARSE_JSON(@entriesJson)
    )
    WHERE source = 'youtube'
      AND source_item_id = @videoId
  `;

  await bq.query({ params: { entriesJson, flatText, videoId }, query: sql });
}
