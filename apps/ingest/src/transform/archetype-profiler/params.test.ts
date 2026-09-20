import * as S from "effect/Schema";
import { describe, expect, it } from "vitest";

import { ArchetypeProfilerParamsSchema, resolveFormatWindow } from "./params.js";

describe("ArchetypeProfilerParamsSchema", () => {
  it("defaults to the distinct-list floor", () => {
    const decoded = S.decodeUnknownSync(ArchetypeProfilerParamsSchema)({});

    expect(decoded.minDistinctLists).toBe(10);
    expect("minWeightedLists" in decoded).toBe(false);
    expect("formatStart" in decoded).toBe(false);
  });
});

describe("resolveFormatWindow", () => {
  const now = new Date("2026-09-20T00:00:00Z");

  it("prefers an explicit formatStart override", () => {
    expect(resolveFormatWindow({ format: "TEF-PBL", formatStart: "2026-06-01", now })).toEqual({
      basis: "override",
      start: "2026-06-01",
    });
  });

  it("uses the rotation date for the oldest legal set of a detected format", () => {
    expect(resolveFormatWindow({ format: "TEF-PBL", now })).toEqual({
      basis: "rotation",
      start: "2026-04-10",
    });
  });

  it("does not use a set release date when the format is known", () => {
    expect(resolveFormatWindow({ format: "TEF-POR", now }).start).not.toBe("2024-03-22");
  });

  it("falls back to the most recent rotation when no format is given", () => {
    expect(resolveFormatWindow({ now })).toEqual({ basis: "rotation", start: "2026-04-10" });
  });

  it("falls back to the most recent rotation for an unknown format", () => {
    expect(resolveFormatWindow({ format: "XYZ-ABC", now })).toEqual({
      basis: "rotation",
      start: "2026-04-10",
    });
  });

  it("uses the previous rotation when now is before the latest one", () => {
    expect(resolveFormatWindow({ now: new Date("2026-03-01T00:00:00Z") })).toEqual({
      basis: "rotation",
      start: "2025-04-11",
    });
  });

  it("uses a rolling 90-day window when the rotation table is stale", () => {
    const stale = new Date("2027-06-01T00:00:00Z");
    expect(resolveFormatWindow({ now: stale })).toEqual({ basis: "rolling", start: "2027-03-03" });
  });

  it("honours a custom rolling window length", () => {
    const stale = new Date("2027-06-01T00:00:00Z");
    expect(resolveFormatWindow({ now: stale, windowDays: 30 }).start).toBe("2027-05-02");
  });
});
