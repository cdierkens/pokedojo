import { describe, expect, it } from "vitest";

import { makeArchetypeProfilerPipeline } from "./pipeline.js";

describe("makeArchetypeProfilerPipeline", () => {
  it("reads the full decklist window", () => {
    const pipeline = makeArchetypeProfilerPipeline();
    const query = pipeline.inputQuery({});

    expect(pipeline.useWatermark).toBe(false);
    expect(query).toMatchObject({
      contentType: "deck_list",
      limit: 50_000,
      source: "limitless",
    });
    expect(query.since).toBeUndefined();
  });
});
