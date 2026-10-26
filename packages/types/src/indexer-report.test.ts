import { Schema as S } from "effect";
import { describe, expect, it } from "vitest";

import { IndexerReportReadSchema, IndexerReportSchema } from "./indexer-report.js";

const BASE = {
  classified: { added: 2, before: 1, failed: [] },
  durationMs: 1200,
  embedded: { added: 1, before: 2, failed: [] },
  legalCount: 3000,
  lowConfidence: 4,
  ranAt: "2026-10-25T09:00:00.000Z",
  zeroEntryClassified: 1,
};

describe("IndexerReportSchema", () => {
  it("decodes the current ruleset field", () => {
    const report = { ...BASE, ruleset: "standard" };
    expect(S.decodeUnknownSync(IndexerReportSchema)(report)).toEqual(report);
  });
});

describe("IndexerReportReadSchema", () => {
  it("decodes a current report", () => {
    const report = { ...BASE, ruleset: "standard" };
    expect(S.decodeUnknownSync(IndexerReportReadSchema)(report)).toEqual(report);
  });

  it("maps a legacy format field to ruleset", () => {
    const legacy = { ...BASE, format: "standard" };
    expect(S.decodeUnknownSync(IndexerReportReadSchema)(legacy)).toEqual({
      ...BASE,
      ruleset: "standard",
    });
  });

  it("rejects a report with neither field", () => {
    expect(() => S.decodeUnknownSync(IndexerReportReadSchema)(BASE)).toThrow();
  });
});
