/**
 * BigQuery helpers for transcript backfill.
 *
 * Discovers YouTube VOD rows with missing transcripts and writes
 * fetched transcripts back via single-row UPDATE.
 */
import { BigQuery } from "@google-cloud/bigquery";

const DATASET = process.env.BIGQUERY_DATASET ?? "pokedojo_ingest";
const TABLE = process.env.BIGQUERY_TABLE ?? "raw_items";

export const UNAVAILABLE_SENTINEL = "__unavailable__";

export interface TranscriptCandidate {
  readonly sourceItemId: string;
  readonly title: string;
}

export interface BackfillSummary {
  readonly errors: ReadonlyArray<{ videoId: string; error: string }>;
  readonly fetched: number;
  readonly total: number;
  readonly unavailable: number;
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
      title
    FROM \`${DATASET}.${TABLE}\`
    WHERE source = 'youtube'
      AND content_type = 'vod_transcript'
      AND JSON_VALUE(metadata, '$.transcript_text') IS NULL
    ORDER BY ingested_at DESC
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
