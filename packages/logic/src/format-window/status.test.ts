import type { FormatWindowDoc } from "@pokedojo/types";

import { describe, expect, it } from "vitest";

import { FORMAT_WINDOW_STALE_MS, formatWindowStatus } from "./status.js";

const DOC: FormatWindowDoc = {
  fetchedAt: "2026-10-01T00:00:00.000Z",
  label: "TEF-30C",
  ruleset: { id: "standard", label: "Standard" },
  sourceUrl: "https://limitlesstcg.com/decks",
};

describe("formatWindowStatus", () => {
  it("is missing without a document", () => {
    expect(formatWindowStatus(null, new Date("2026-10-01T00:00:00.000Z"))).toBe("missing");
  });

  it("is available at the 14-day edge", () => {
    const exactlyFourteenDays = new Date(Date.parse(DOC.fetchedAt) + FORMAT_WINDOW_STALE_MS);
    expect(formatWindowStatus(DOC, exactlyFourteenDays)).toBe("available");
  });

  it("is stale just past the 14-day edge", () => {
    const justPast = new Date(Date.parse(DOC.fetchedAt) + FORMAT_WINDOW_STALE_MS + 1);
    expect(formatWindowStatus(DOC, justPast)).toBe("stale");
  });

  it("treats an invalid timestamp as stale, not current", () => {
    expect(formatWindowStatus({ ...DOC, fetchedAt: "not-a-date" }, new Date("2026-10-24T00:00:00.000Z"))).toBe(
      "stale",
    );
  });

  it("is available before the edge", () => {
    expect(formatWindowStatus(DOC, new Date("2026-10-10T00:00:00.000Z"))).toBe("available");
  });
});
