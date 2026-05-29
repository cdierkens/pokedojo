import { Effect, Schema } from "effect";
import { describe, expect, it } from "vitest";

import type { Pass, PassContext } from "../types.js";

import { geminiCacheStubs } from "../../test-helpers/gemini-stubs.js";
import { PassExecutionError } from "../errors.js";
import { runPipeline } from "../runner.js";

// --- Test helpers ---

const makeCtx = (): PassContext => ({
  llm: {
    ...geminiCacheStubs,
    generateContent: () => Effect.succeed("test"),
    generateJson: () => Effect.succeed({}),
  },
  params: {},
  passOutputs: {},
  runId: "test-run-001",
});

const uppercasePass: Pass<string, string> = {
  execute: (input, _ctx) => Effect.succeed(input.map((s) => s.toUpperCase())),
  name: "uppercase",
  outputSchema: Schema.String,
};

const lengthPass: Pass<string, number> = {
  execute: (input, _ctx) => Effect.succeed(input.map((s) => s.length)),
  name: "length",
  outputSchema: Schema.Number,
  outputTable: "test_lengths",
};

// --- Tests ---

describe("PipelineRunner", () => {
  it("executes passes sequentially and chains outputs", async () => {
    const result = await Effect.runPromise(
      runPipeline({
        ctx: makeCtx(),
        input: ["hello", "world"],
        passes: [uppercasePass, lengthPass],
        writeToBQ: () => Effect.succeed(undefined),
      }),
    );

    expect(result.status).toBe("completed");
    expect(result.passResults).toHaveLength(2);
    expect(result.passResults[0].passName).toBe("uppercase");
    expect(result.passResults[0].outputCount).toBe(2);
    expect(result.passResults[1].passName).toBe("length");
    expect(result.passResults[1].outputCount).toBe(2);
  });

  it("starts from a specific pass index", async () => {
    const result = await Effect.runPromise(
      runPipeline({
        ctx: makeCtx(),
        input: ["HELLO", "WORLD"],
        passes: [uppercasePass, lengthPass],
        startFromPass: 1,
        writeToBQ: () => Effect.succeed(undefined),
      }),
    );

    expect(result.passResults).toHaveLength(1);
    expect(result.passResults[0].passName).toBe("length");
    expect(result.passResults[0].outputCount).toBe(2);
  });

  it("calls writeToBQ only for passes with outputTable", async () => {
    const writes: string[] = [];

    const result = await Effect.runPromise(
      runPipeline({
        ctx: makeCtx(),
        input: ["hello"],
        passes: [uppercasePass, lengthPass],
        writeToBQ: (table, _rows) => {
          writes.push(table);
          return Effect.succeed(undefined);
        },
      }),
    );

    expect(result.status).toBe("completed");
    // Only lengthPass has outputTable
    expect(writes).toEqual(["test_lengths"]);
  });

  it("returns failed status when a pass errors", async () => {
    const failPass: Pass<string, string> = {
      execute: () =>
        Effect.fail(
          new PassExecutionError({
            message: "LLM timeout",
            pass: "fail-pass",
          }),
        ),
      name: "fail-pass",
      outputSchema: Schema.String,
    };

    const result = await Effect.runPromise(
      runPipeline({
        ctx: makeCtx(),
        input: ["hello"],
        passes: [failPass],
        writeToBQ: () => Effect.succeed(undefined),
      }),
    );

    expect(result.status).toBe("failed");
    expect(result.passResults[0].errors).toHaveLength(1);
    expect(result.passResults[0].errors[0]).toContain("LLM timeout");
  });
});
