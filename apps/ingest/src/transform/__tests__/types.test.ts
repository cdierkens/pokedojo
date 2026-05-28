import { Effect, Schema } from "effect";
import { describe, expect, it } from "vitest";

import type { Pass, Pipeline } from "../types.js";

describe("Transform core types", () => {
  it("Pass interface is structurally correct", () => {
    const testPass: Pass<string, number> = {
      execute: (input, _ctx) => Effect.succeed(input.map((s) => s.length)),
      name: "test-pass",
      outputSchema: Schema.Number,
      outputTable: "test_output",
    };
    expect(testPass.name).toBe("test-pass");
    expect(testPass.outputTable).toBe("test_output");
  });

  it("Pass with no outputTable is valid (in-memory only)", () => {
    const memoryPass: Pass<string, string> = {
      execute: (input, _ctx) => Effect.succeed(input.map((s) => s.toUpperCase())),
      name: "uppercase",
      outputSchema: Schema.String,
    };
    expect(memoryPass.outputTable).toBeUndefined();
  });

  it("Pipeline interface is structurally correct", () => {
    const pipeline: Pipeline = {
      description: "Test pipeline for type checking",
      inputQuery: (params) => ({
        contentType: "vod_transcript",
        since: typeof params.since === "string" ? params.since : undefined,
      }),
      name: "test-pipeline",
      passes: [],
    };
    expect(pipeline.name).toBe("test-pipeline");
  });
});
