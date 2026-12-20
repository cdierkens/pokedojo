import { describe, expect, it } from "vitest";

import { isPublishedEdition } from "./publication.js";

describe("isPublishedEdition", () => {
  it("returns true only when publishedAt is present", () => {
    expect(isPublishedEdition({ publishedAt: "2026-12-20T05:00:00.000Z" })).toBe(true);
  });

  it("returns false when publishedAt is absent regardless of email status", () => {
    for (const status of ["draft", "approved", "sending", "sent"] as const) {
      expect(isPublishedEdition({ status })).toBe(false);
    }
  });
});
