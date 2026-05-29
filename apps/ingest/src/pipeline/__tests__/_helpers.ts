/**
 * Shared test mock helpers for pipeline tests.
 * Constructs proper typed objects without type assertions.
 */
import type { IngestRun } from "@pokedojo/ingest-framework";

import type { RawItemRow } from "../../bigquery/schema.js";

// ---------------------------------------------------------------------------
// Fake IngestRun
// ---------------------------------------------------------------------------

export const fakeIngestRun = (overrides: Partial<IngestRun> = {}): IngestRun => ({
  completedAt: null,
  errors: [],
  id: "run-1",
  itemsFailed: 0,
  itemsProcessed: 0,
  source: "pipeline:decision-trainer",
  startedAt: new Date("2026-01-01"),
  status: "running",
  ...overrides,
});

// ---------------------------------------------------------------------------
// Fake RawItemRow
// ---------------------------------------------------------------------------

export const fakeRawItemRow = (overrides: Partial<RawItemRow> = {}): RawItemRow => ({
  category: "video",
  content_hash: "abc123",
  content_type: "vod_transcript",
  ingested_at: "2026-01-01T00:00:00Z",
  metadata: null,
  published_at: "2026-01-01T00:00:00Z",
  row_id: "row-1",
  run_id: "run-0",
  source: "youtube",
  source_item_id: "video-1",
  tags: [],
  title: "Test VOD",
  ...overrides,
});
