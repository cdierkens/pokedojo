import { describe, expect, it } from "vitest";

import { NEWSLETTER_CONTENT_TYPES, newsletterInputQuery, newsletterPipeline } from "../pipeline.js";

const NOW = new Date("2026-09-10T06:00:00.000Z");

describe("newsletterPipeline input", () => {
  it("does not use the ingest watermark", () => {
    expect(newsletterPipeline.useWatermark).toBe(false);
  });

  it("windows on published_at over the trailing 7 days", () => {
    const query = newsletterInputQuery({}, NOW);
    expect(query.publishedSince).toBe("2026-09-03T06:00:00.000Z");
  });

  it("honours a since override as the published_at floor", () => {
    const query = newsletterInputQuery({ since: "2026-08-01T00:00:00Z" }, NOW);
    expect(query.publishedSince).toBe("2026-08-01T00:00:00Z");
  });

  it("dedups per source item and reads the full week (not the default 100)", () => {
    const query = newsletterInputQuery({}, NOW);
    expect(query.dedupBySourceItem).toBe(true);
    expect(query.limit).toBe(1000);
  });

  it("uses the same content-type allowlist as the manual curate job", () => {
    const query = newsletterInputQuery({}, NOW);
    expect(query.includeContentTypes).toEqual(NEWSLETTER_CONTENT_TYPES);
    expect(query.excludeContentTypes).toBeUndefined();
    expect(NEWSLETTER_CONTENT_TYPES).toEqual([
      "article",
      "community_video",
      "post",
      "tournament_result",
      "tweet",
      "vod_transcript",
    ]);
  });
});
