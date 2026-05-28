import { HttpServerRequest, HttpServerResponse } from "@effect/platform";
import { HttpRouter } from "@effect/platform";
import { Effect, Schema } from "effect";
import { randomUUID } from "node:crypto";

import type { PassContext, Pipeline } from "../transform/types.js";

import { GeminiService, GeminiServiceLive } from "../summarize/gemini.js";
import { decisionTrainerPipeline } from "../transform/decision-trainer/pipeline.js";
import { runPipeline } from "../transform/runner.js";

// --- Pipeline registry ---

const pipelines: Record<string, Pipeline> = {
  "decision-trainer": decisionTrainerPipeline,
};

// --- Request Schema ---

const TransformBody = Schema.Struct({
  input: Schema.optional(Schema.Array(Schema.Unknown)),
  params: Schema.optional(Schema.Record({ key: Schema.String, value: Schema.Unknown })),
  startFromPass: Schema.optional(Schema.Number),
});

// --- Handler ---

export const transformHandler = Effect.gen(function* () {
  const routeParams = yield* HttpRouter.params;
  const pipelineName = routeParams.pipeline ?? "";

  const pipeline = pipelines[pipelineName];
  if (!pipeline) {
    return yield* HttpServerResponse.json(
      { error: `Pipeline not found: ${pipelineName}` },
      { status: 404 },
    );
  }

  const body = yield* HttpServerRequest.schemaBodyJson(TransformBody);
  const params = body.params ?? {};
  const runId = `${pipeline.name}-${randomUUID().slice(0, 8)}`;

  // Build context
  const llm = yield* GeminiService;
  const ctx: PassContext = { llm, params, passOutputs: {}, runId };

  // Input: either passed directly (for testing) or read from BQ (future)
  const input = body.input ?? [];

  const writeToBQ = (_table: string, _rows: readonly unknown[]) =>
    Effect.succeed(undefined);

  const result = yield* runPipeline({
    ctx,
    input,
    passes: pipeline.passes,
    startFromPass: body.startFromPass,
    writeToBQ,
  });

  return yield* HttpServerResponse.json(
    {
      outputs: result.outputs,
      passResults: result.passResults.map((r) => ({
        errors: r.errors,
        inputCount: r.inputCount,
        outputCount: r.outputCount,
        passName: r.passName,
      })),
      runId: result.runId,
      status: result.status,
    },
    { status: result.status === "failed" ? 500 : 200 },
  );
}).pipe(
  Effect.provide(GeminiServiceLive),
  Effect.catchAll((error) => {
    if (error && typeof error === "object" && "_tag" in error) {
      const tag = String(error._tag);
      if (tag === "ParseError" || tag === "RequestError") {
        return HttpServerResponse.json(
          { error: "Invalid request body" },
          { status: 400 },
        );
      }
    }
    const message =
      error && typeof error === "object" && "message" in error
        ? String(error.message)
        : "Unknown error";
    return HttpServerResponse.json(
      { error: message, tag: "UnknownError" },
      { status: 500 },
    );
  }),
);
