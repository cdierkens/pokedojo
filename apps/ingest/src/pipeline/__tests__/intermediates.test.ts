import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import { makePipelineIntermediatesTest } from "../intermediates.js";

describe("PipelineIntermediates (in-memory)", () => {
  it("writes and reads back intermediate data", async () => {
    const { PipelineIntermediates } = await import("../intermediates.js");
    const { layer } = makePipelineIntermediatesTest();

    const testProgram = Effect.gen(function* () {
      const svc = yield* PipelineIntermediates;

      yield* svc.write({
        itemId: "item-1",
        output: { decisions: [{ action: "attack", reason: "damage" }] },
        passName: "extraction",
        runId: "run-abc",
      });

      const result = yield* svc.read({
        itemId: "item-1",
        passName: "extraction",
        runId: "run-abc",
      });

      return result;
    }).pipe(Effect.provide(layer));

    const output = await Effect.runPromise(testProgram);
    expect(output).toEqual({ decisions: [{ action: "attack", reason: "damage" }] });
  });

  it("fails with PipelineIntermediateReadError for missing data", async () => {
    const { PipelineIntermediates } = await import("../intermediates.js");
    const { layer } = makePipelineIntermediatesTest();

    const testProgram = Effect.gen(function* () {
      const svc = yield* PipelineIntermediates;
      return yield* svc.read({
        itemId: "nonexistent",
        passName: "extraction",
        runId: "run-abc",
      });
    }).pipe(Effect.provide(layer));

    const exit = await Effect.runPromiseExit(testProgram);
    expect(exit._tag).toBe("Failure");
    expect(JSON.stringify(exit)).toContain("PipelineIntermediateReadError");
  });

  it("overwrites existing intermediate on re-write", async () => {
    const { PipelineIntermediates } = await import("../intermediates.js");
    const { layer } = makePipelineIntermediatesTest();

    const testProgram = Effect.gen(function* () {
      const svc = yield* PipelineIntermediates;

      yield* svc.write({
        itemId: "item-1",
        output: { version: 1 },
        passName: "annotation",
        runId: "run-1",
      });

      yield* svc.write({
        itemId: "item-1",
        output: { version: 2 },
        passName: "annotation",
        runId: "run-1",
      });

      return yield* svc.read({
        itemId: "item-1",
        passName: "annotation",
        runId: "run-1",
      });
    }).pipe(Effect.provide(layer));

    const output = await Effect.runPromise(testProgram);
    expect(output).toEqual({ version: 2 });
  });

  it("isolates data by runId, passName, and itemId", async () => {
    const { PipelineIntermediates } = await import("../intermediates.js");
    const { layer } = makePipelineIntermediatesTest();

    const testProgram = Effect.gen(function* () {
      const svc = yield* PipelineIntermediates;

      yield* svc.write({ itemId: "item-1", output: "A", passName: "pass-a", runId: "run-1" });
      yield* svc.write({ itemId: "item-1", output: "B", passName: "pass-b", runId: "run-1" });
      yield* svc.write({ itemId: "item-2", output: "C", passName: "pass-a", runId: "run-1" });
      yield* svc.write({ itemId: "item-1", output: "D", passName: "pass-a", runId: "run-2" });

      const a = yield* svc.read({ itemId: "item-1", passName: "pass-a", runId: "run-1" });
      const b = yield* svc.read({ itemId: "item-1", passName: "pass-b", runId: "run-1" });
      const c = yield* svc.read({ itemId: "item-2", passName: "pass-a", runId: "run-1" });
      const d = yield* svc.read({ itemId: "item-1", passName: "pass-a", runId: "run-2" });

      return { a, b, c, d };
    }).pipe(Effect.provide(layer));

    const result = await Effect.runPromise(testProgram);
    expect(result).toEqual({ a: "A", b: "B", c: "C", d: "D" });
  });

  describe("readOptional (distinguishes not-found from infra failure)", () => {
    it("returns null when intermediate does not exist", async () => {
      const { PipelineIntermediates } = await import("../intermediates.js");
      const { layer } = makePipelineIntermediatesTest();

      const testProgram = Effect.gen(function* () {
        const svc = yield* PipelineIntermediates;
        return yield* svc.readOptional({
          itemId: "missing",
          passName: "pass-x",
          runId: "run-1",
        });
      }).pipe(Effect.provide(layer));

      const result = await Effect.runPromise(testProgram);
      expect(result).toBeNull();
    });

    it("returns the value when intermediate exists", async () => {
      const { PipelineIntermediates } = await import("../intermediates.js");
      const { layer } = makePipelineIntermediatesTest();

      const testProgram = Effect.gen(function* () {
        const svc = yield* PipelineIntermediates;
        yield* svc.write({
          itemId: "item-1",
          output: { hello: "world" },
          passName: "pass-x",
          runId: "run-1",
        });
        return yield* svc.readOptional({
          itemId: "item-1",
          passName: "pass-x",
          runId: "run-1",
        });
      }).pipe(Effect.provide(layer));

      const result = await Effect.runPromise(testProgram);
      expect(result).toEqual({ hello: "world" });
    });
  });
});
