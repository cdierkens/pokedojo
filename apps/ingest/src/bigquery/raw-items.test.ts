import { describe, expect, it } from "vitest";

import {
  compactRawItemsStatement,
  latestRawItems,
  RAW_ITEM_IDENTITY,
  rawItemsDuplicateReportQuery,
} from "./raw-items.js";

const table = { dataset: "ds", projectId: "proj", table: "tbl" };

const normalize = (sql: string): string => sql.replace(/\s+/g, " ").trim();

describe("RAW_ITEM_IDENTITY", () => {
  it("is (source_item_id, source, content_type) and excludes run provenance", () => {
    expect(RAW_ITEM_IDENTITY).toEqual(["source_item_id", "source", "content_type"]);
  });
});

describe("latestRawItems", () => {
  it("keeps only the newest row per full identity", () => {
    const { sql } = latestRawItems(table);
    const s = normalize(sql);
    expect(s).toContain("FROM `proj.ds.tbl`");
    expect(s).toContain(
      "QUALIFY ROW_NUMBER() OVER (PARTITION BY source_item_id, source, content_type ORDER BY ingested_at DESC, content_hash DESC, run_id DESC) = 1",
    );
  });

  it("is a parenthesised relation callers can select from", () => {
    const { sql } = latestRawItems(table);
    expect(sql.trim().startsWith("(")).toBe(true);
    expect(sql.trim().endsWith(")")).toBe(true);
  });

  it("omits the project when the table reference has none", () => {
    const { sql } = latestRawItems({ dataset: "ds", table: "tbl" });
    expect(normalize(sql)).toContain("FROM `ds.tbl`");
  });

  it("emits WHERE TRUE when no slice is given so QUALIFY stays valid", () => {
    const { params, sql } = latestRawItems(table);
    expect(normalize(sql)).toContain("WHERE TRUE QUALIFY");
    expect(params).toEqual({});
  });

  it("applies ingested_at bounds before dedupe so partitions are pruned", () => {
    const after = new Date("2026-10-01T00:00:00.000Z");
    const since = new Date("2026-09-01T00:00:00.000Z");
    const before = new Date("2026-10-02T00:00:00.000Z");
    const { params, sql } = latestRawItems(table, {
      ingestedAfter: after,
      ingestedBefore: before,
      ingestedSince: since,
    });
    const s = normalize(sql);
    expect(s).toContain("ingested_at > @ri_ingestedAfter");
    expect(s).toContain("ingested_at >= @ri_ingestedSince");
    expect(s).toContain("ingested_at < @ri_ingestedBefore");
    expect(params).toEqual({
      ri_ingestedAfter: after.toISOString(),
      ri_ingestedBefore: before.toISOString(),
      ri_ingestedSince: since.toISOString(),
    });
  });

  it("accepts ISO strings for ingested_at bounds", () => {
    const { params } = latestRawItems(table, { ingestedAfter: "2026-10-01T00:00:00.000Z" });
    expect(params).toEqual({ ri_ingestedAfter: "2026-10-01T00:00:00.000Z" });
  });

  it("filters identity columns before dedupe", () => {
    const { params, sql } = latestRawItems(table, {
      contentTypes: ["deck_list"],
      excludeContentTypes: ["tweet"],
      sources: ["limitless"],
    });
    const s = normalize(sql);
    expect(s).toContain("source IN UNNEST(@ri_sources)");
    expect(s).toContain("content_type IN UNNEST(@ri_contentTypes)");
    expect(s).toContain("content_type NOT IN UNNEST(@ri_excludeContentTypes)");
    expect(params).toEqual({
      ri_contentTypes: ["deck_list"],
      ri_excludeContentTypes: ["tweet"],
      ri_sources: ["limitless"],
    });
  });

  it("treats an empty allowlist as matching nothing, not as no filter", () => {
    const { params, sql } = latestRawItems(table, { contentTypes: [], sources: [] });
    expect(normalize(sql)).toContain("WHERE FALSE AND FALSE QUALIFY");
    expect(params).toEqual({});
  });

  it("treats an empty exclusion list as excluding nothing", () => {
    const { params, sql } = latestRawItems(table, { excludeContentTypes: [] });
    expect(normalize(sql)).toContain("WHERE TRUE QUALIFY");
    expect(params).toEqual({});
  });

  it("prefixes params so one query can reference the relation twice", () => {
    const decks = latestRawItems(table, { sources: ["limitless"] }, { paramPrefix: "d" });
    const tourneys = latestRawItems(table, { sources: ["limitless"] }, { paramPrefix: "t" });
    expect(Object.keys(decks.params)).toEqual(["d_sources"]);
    expect(Object.keys(tourneys.params)).toEqual(["t_sources"]);
    expect(decks.sql).toContain("@d_sources");
    expect(tourneys.sql).toContain("@t_sources");
  });

  it("strips non-identifier characters from the param prefix", () => {
    const { params, sql } = latestRawItems(table, { sources: ["x"] }, { paramPrefix: "x; DROP" });
    expect(Object.keys(params)).toEqual(["xDROP_sources"]);
    expect(sql).not.toContain(";");
  });
});

describe("compactRawItemsStatement", () => {
  it("deletes only rows that a newer version of the same identity supersedes", () => {
    const s = normalize(compactRawItemsStatement(table));
    expect(s).toContain("DELETE FROM `proj.ds.tbl` t WHERE EXISTS");
    // Plain equality: BigQuery rejects a semi-join without one, and the writer schema makes identity non-null.
    expect(s).toContain("n.source_item_id = t.source_item_id");
    expect(s).toContain("n.source = t.source");
    expect(s).toContain("n.content_type = t.content_type");
    expect(s).toContain(
      "((n.ingested_at > t.ingested_at) OR (n.ingested_at = t.ingested_at AND n.content_hash > t.content_hash) OR (n.ingested_at = t.ingested_at AND n.content_hash = t.content_hash AND n.run_id > t.run_id))",
    );
  });

  it("has no time cutoff, so it never needs to skip recent appends", () => {
    expect(compactRawItemsStatement(table)).not.toMatch(/CURRENT_TIMESTAMP|INTERVAL/);
  });
});

describe("rawItemsDuplicateReportQuery", () => {
  it("counts total rows, distinct identities, and rows a newer version supersedes", () => {
    const { params, sql } = rawItemsDuplicateReportQuery(table);
    const s = normalize(sql);
    expect(s).toContain("COUNT(*) AS total_rows");
    expect(s).toContain(
      "COUNT(DISTINCT TO_JSON_STRING(STRUCT(t.source_item_id, t.source, t.content_type))) AS distinct_identities",
    );
    // Same precedence as compaction, so a row counted here is exactly one the DELETE targets.
    expect(s).toContain(
      "COUNTIF(EXISTS ( SELECT 1 FROM `proj.ds.tbl` n WHERE n.source_item_id = t.source_item_id AND n.source = t.source AND n.content_type = t.content_type AND TRUE AND ((n.ingested_at > t.ingested_at) OR (n.ingested_at = t.ingested_at AND n.content_hash > t.content_hash) OR (n.ingested_at = t.ingested_at AND n.content_hash = t.content_hash AND n.run_id > t.run_id)) )) AS superseded_rows",
    );
    expect(s).toContain("FROM `proj.ds.tbl` t WHERE TRUE");
    expect(params).toEqual({});
  });

  it("ignores rows appended after a point in time on both sides of the comparison", () => {
    const asOf = new Date("2026-10-03T03:00:00.000Z");
    const { params, sql } = rawItemsDuplicateReportQuery(table, { asOf });
    const s = normalize(sql);
    expect(s).toContain("AND n.ingested_at < @asOf AND");
    expect(s).toMatch(/FROM `proj\.ds\.tbl` t WHERE t\.ingested_at < @asOf$/);
    expect(params).toEqual({ asOf: "2026-10-03T03:00:00.000Z" });
  });
});
