import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import { getPipeline } from "../pipeline-registry.js";
import { formatWindowPipeline } from "./pipeline.js";

describe("format-window pipeline", () => {
  it("is registered", async () => {
    const pipeline = await Effect.runPromise(getPipeline("format-window"));
    expect(pipeline.name).toBe("format-window");
  });

  it("reads the latest Limitless meta snapshot without the ingest watermark", () => {
    expect(formatWindowPipeline.inputQuery({})).toEqual({
      contentType: "meta_snapshot",
      limit: 1000,
      source: "limitless",
    });
    expect(formatWindowPipeline.useWatermark).toBe(false);
  });

  it("is scheduled after the Wednesday Limitless meta run", () => {
    expect(formatWindowPipeline.schedule).toBe("0 13 * * 3");
    expect(formatWindowPipeline.passes.map((pass) => pass.name)).toEqual(["format-window"]);
  });
});
