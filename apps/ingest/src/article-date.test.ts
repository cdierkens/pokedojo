import { describe, expect, it } from "vitest";

import { parseListingDate, parsePublishedTimestamp } from "./article-date.js";

describe("parseListingDate", () => {
  it("parses named listing dates for several days in one month", () => {
    expect(parseListingDate("Dec 1, 2026 at 9:00 AM")).toBe("2026-12-01");
    expect(parseListingDate("Dec 16, 2026 at 6:00 PM")).toBe("2026-12-16");
    expect(parseListingDate("December 21, 2026")).toBe("2026-12-21");
  });

  it("rejects impossible named calendar dates", () => {
    expect(parseListingDate("Feb 30, 2026")).toBeUndefined();
    expect(parseListingDate("Apr 31, 2026")).toBeUndefined();
  });

  it("rejects non-month words that share a month prefix", () => {
    expect(parseListingDate("Market 21, 2026")).toBeUndefined();
    expect(parseListingDate("Marching 21, 2026")).toBeUndefined();
  });

  it("validates leap days", () => {
    expect(parseListingDate("Feb 29, 2024")).toBe("2024-02-29");
    expect(parseListingDate("Feb 29, 2026")).toBeUndefined();
    expect(parseListingDate("Feb 29, 2000")).toBe("2000-02-29");
    expect(parseListingDate("Feb 29, 2100")).toBeUndefined();
  });

  it("parses ISO dates and zoned timestamps to UTC days", () => {
    expect(parseListingDate("2026-12-17")).toBe("2026-12-17");
    expect(parseListingDate("2026-12-17T23:30:00-08:00")).toBe("2026-12-18");
  });

  it("rejects invalid ISO dates and offset-less timestamps", () => {
    expect(parseListingDate("2026-13-01")).toBeUndefined();
    expect(parseListingDate("2026-02-30")).toBeUndefined();
    expect(parseListingDate("2026-12-17T12:00:00")).toBeUndefined();
  });
});

describe("parsePublishedTimestamp", () => {
  it("normalizes date-only and zoned timestamps to UTC", () => {
    expect(parsePublishedTimestamp("2026-05-01")).toBe("2026-05-01T00:00:00.000Z");
    expect(parsePublishedTimestamp("2026-12-16T18:00:42+00:00")).toBe("2026-12-16T18:00:42.000Z");
    expect(parsePublishedTimestamp("2026-12-21T11:38:00-08:00")).toBe("2026-12-21T19:38:00.000Z");
  });

  it("rejects malformed and offset-less timestamps", () => {
    expect(parsePublishedTimestamp(undefined)).toBeUndefined();
    expect(parsePublishedTimestamp("not-a-date")).toBeUndefined();
    expect(parsePublishedTimestamp("2026-02-30")).toBeUndefined();
    expect(parsePublishedTimestamp("2026-12-16T18:00:42")).toBeUndefined();
  });

  it("rejects timestamps outside BigQuery TIMESTAMP range", () => {
    expect(parsePublishedTimestamp("0000-01-01")).toBeUndefined();
    expect(parsePublishedTimestamp("9999-12-31T23:59:59-08:00")).toBeUndefined();
  });
});
