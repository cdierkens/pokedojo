import { describe, expect, it } from "vitest";

import type { RawItemRow } from "../../bigquery/schema.js";

import { projectFormatWindow } from "./pass.js";

const row = (overrides: Partial<RawItemRow> = {}): RawItemRow => ({
  category: "meta-analysis",
  content_hash: "hash",
  content_type: "meta_snapshot",
  ingested_at: "2026-10-22T00:00:00.000Z",
  metadata: { deck_id: "1", format: "TEF-30C" },
  published_at: null,
  row_id: "limitless:meta:1",
  run_id: "run-1",
  source: "limitless",
  source_item_id: "1",
  tags: [],
  title: "Deck 1",
  ...overrides,
});

describe("projectFormatWindow", () => {
  it("projects the newest run's consistent label", () => {
    const docs = projectFormatWindow([
      row({ ingested_at: "2026-10-01T00:00:00.000Z", metadata: { format: "TEF-30C" }, run_id: "old" }),
      row({ ingested_at: "2026-10-22T00:00:00.000Z", metadata: { format: "TEF-DLR" }, run_id: "new" }),
      row({
        ingested_at: "2026-10-22T01:00:00.000Z",
        metadata: { format: "TEF-DLR" },
        row_id: "limitless:meta:2",
        run_id: "new",
        source_item_id: "2",
      }),
    ]);

    expect(docs).toEqual([{
      fetchedAt: "2026-10-22T01:00:00.000Z",
      label: "TEF-DLR",
      ruleset: { id: "standard", label: "Standard" },
      sourceUrl: "https://limitlesstcg.com/decks",
    }]);
  });

  it("accepts a label the bundled catalog may not know yet", () => {
    expect(projectFormatWindow([row({ metadata: { format: "ZZZ-99" } })])).toMatchObject([
      { label: "ZZZ-99" },
    ]);
  });

  it("returns no document for an inconsistent newest run", () => {
    expect(
      projectFormatWindow([
        row({ metadata: { format: "TEF-30C" }, source_item_id: "1" }),
        row({ metadata: { format: "TEF-DLR" }, row_id: "limitless:meta:2", source_item_id: "2" }),
      ]),
    ).toEqual([]);
  });

  it("returns no document when a newest-run row has no label", () => {
    expect(
      projectFormatWindow([
        row({ metadata: { format: "TEF-30C" }, source_item_id: "1" }),
        row({ metadata: {}, row_id: "limitless:meta:2", source_item_id: "2" }),
      ]),
    ).toEqual([]);
  });

  it("returns no document for an empty or invalid newest run", () => {
    expect(projectFormatWindow([row({ metadata: { format: "" } })])).toEqual([]);
    expect(projectFormatWindow([row({ metadata: { format: "standard" } })])).toEqual([]);
  });

  it("does not fall back to an older good run", () => {
    expect(
      projectFormatWindow([
        row({ ingested_at: "2026-10-01T00:00:00.000Z", metadata: { format: "TEF-30C" }, run_id: "old" }),
        row({ ingested_at: "2026-10-22T00:00:00.000Z", metadata: { format: "" }, run_id: "new" }),
      ]),
    ).toEqual([]);
  });

  it("falls back to ingested_at when run_id is absent", () => {
    const docs = projectFormatWindow([
      row({ ingested_at: "2026-10-01T00:00:00.000Z", metadata: { format: "TEF-30C" }, run_id: "" }),
      row({
        ingested_at: "2026-10-22T00:00:00.000Z",
        metadata: { format: "TEF-DLR" },
        row_id: "limitless:meta:2",
        run_id: "",
        source_item_id: "2",
      }),
    ]);
    expect(docs).toMatchObject([{ label: "TEF-DLR" }]);
  });

  it("canonicalises the newest ingested_at into an ISO instant", () => {
    const docs = projectFormatWindow([row({ ingested_at: "2026-10-22 01:02:03+00" })]);
    expect(docs).toMatchObject([{ fetchedAt: "2026-10-22T01:02:03.000Z" }]);
  });

  it("returns no document when the newest timestamp is invalid", () => {
    expect(projectFormatWindow([row({ ingested_at: "not-a-timestamp" })])).toEqual([]);
  });

  it("returns no document for no rows", () => {
    expect(projectFormatWindow([])).toEqual([]);
  });
});
