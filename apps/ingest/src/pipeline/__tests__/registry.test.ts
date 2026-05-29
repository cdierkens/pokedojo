import { Effect, Schema } from "effect";
import { describe, expect, it } from "vitest";

import type { PassContext } from "../../transform/types.js";

import { makePipelineRegistry, registerPipeline } from "../registry.js";

describe("PipelineRegistry", () => {
  it("resolves a registered pipeline", async () => {
    const registry = makePipelineRegistry();

    const result = await Effect.runPromise(registry.resolve("decision-trainer"));

    expect(result.config.name).toBe("decision-trainer");
    expect(result.config.passes).toHaveLength(3);
    expect(result.passes).toHaveLength(3);
  });

  it("returns correct pass configs for decision-trainer", async () => {
    const registry = makePipelineRegistry();

    const result = await Effect.runPromise(registry.resolve("decision-trainer"));

    expect(result.config.passes[0]).toEqual({
      isFinal: false,
      name: "extraction",
      outputTable: "dt_extraction",
    });
    expect(result.config.passes[2]).toEqual({
      isFinal: true,
      name: "pro-replay",
      outputTable: "dt_pro_replay",
    });
  });

  it("returns inputQuery that filters youtube vod_transcript", async () => {
    const registry = makePipelineRegistry();

    const result = await Effect.runPromise(registry.resolve("decision-trainer"));
    const query = result.config.inputQuery({});

    expect(query.source).toBe("youtube");
    expect(query.contentType).toBe("vod_transcript");
  });

  it("fails with PipelineNotRegisteredError for unknown pipeline", async () => {
    const registry = makePipelineRegistry();

    const result = await Effect.runPromiseExit(registry.resolve("nonexistent"));

    expect(result._tag).toBe("Failure");
    if (result._tag === "Failure") {
      const error = result.cause;
      expect(JSON.stringify(error)).toContain("PipelineNotRegisteredError");
    }
  });

  it("registerPipeline adds to the static map", async () => {
    registerPipeline({
      config: {
        description: "Test pipeline",
        inputQuery: () => ({ source: "test" }),
        name: "__test-pipeline__",
        passes: [{ isFinal: true, name: "only-pass", outputTable: "test_out" }],
      },
      passes: [{ execute: (_input: readonly unknown[], _ctx: PassContext) => Effect.succeed([]), name: "only-pass", outputSchema: Schema.Unknown }],
    });

    const registry = makePipelineRegistry();
    const result = await Effect.runPromise(registry.resolve("__test-pipeline__"));
    expect(result.config.name).toBe("__test-pipeline__");
  });
});
