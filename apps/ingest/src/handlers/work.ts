import { HttpServerRequest, HttpServerResponse } from "@effect/platform";
import { Effect, Schema } from "effect";

import { WorkOrchestrator } from "../orchestration/index.js";
import { PipelineLayers } from "../pipeline/layers.js";
import { workPipelineUnit } from "../pipeline/pipeline-worker.js";

// --- Request Schemas ---

const SourceWorkBody = Schema.Struct({
  runId: Schema.String,
  source: Schema.String,
  unit: Schema.Struct({
    id: Schema.String,
    metadata: Schema.optional(Schema.Record({ key: Schema.String, value: Schema.Unknown })),
  }),
});

const PipelineWorkBody = Schema.Struct({
  itemId: Schema.String,
  passIndex: Schema.Number,
  pipeline: Schema.String,
  runId: Schema.String,
  type: Schema.Literal("pipeline"),
});

// --- Handler ---

export const workHandler = Effect.gen(function* () {
  // Read raw body to discriminate
  const raw = yield* HttpServerRequest.schemaBodyJson(
    Schema.Record({ key: Schema.String, value: Schema.Unknown }),
  );

  // Pipeline work
  if ("type" in raw && raw.type === "pipeline") {
    const body = yield* Schema.decodeUnknown(PipelineWorkBody)(raw);
    const result = yield* workPipelineUnit(body).pipe(
      Effect.provide(PipelineLayers),
      Effect.annotateLogs({ mode: "work", pipeline: body.pipeline, runId: body.runId }),
    );
    return yield* HttpServerResponse.json(result, { status: 200 });
  }

  // Source work (existing behavior)
  const body = yield* Schema.decodeUnknown(SourceWorkBody)(raw);
  const orchestrator = yield* WorkOrchestrator;
  const result = yield* orchestrator.work(
    body.source,
    body.runId,
    body.unit.id,
    body.unit.metadata ?? {}
  ).pipe(
    Effect.annotateLogs({ mode: "work", runId: body.runId, source: body.source, unitId: body.unit.id }),
  );

  // Diagnostic: force stdout so Cloud Run logs capture it
  process.stdout.write(JSON.stringify({
    _msg: "work_result",
    runId: body.runId,
    source: body.source,
    status: result.status,
    unitId: result.unitId,
    ...(result.rowsWritten != null && { rowsWritten: result.rowsWritten }),
    ...(result.error && { error: result.error }),
  }) + "\n");

  return yield* HttpServerResponse.json(
    {
      error: result.error,
      rowsWritten: result.rowsWritten,
      status: result.status,
      unitId: result.unitId,
    },
    { status: 200 }
  );
}).pipe(
  Effect.catchAll((error) => {
    const message = error && typeof error === "object" && "message" in error 
      ? String(error.message)
      : "Unknown error";
    const tag = error && typeof error === "object" && "_tag" in error ? String(error._tag) : "UnknownError";

    // Diagnostic: force stdout so Cloud Run logs capture errors
    process.stdout.write(JSON.stringify({ _msg: "work_error", message, tag }) + "\n");
    if (tag !== "UnknownError") {
      switch (tag) {
        case "FirestoreIndexMissingError":
        case "FirestoreNotFoundError":
        case "FirestorePermissionError":
        case "RunTrackerError":
          return HttpServerResponse.json(
            { error: message, tag },
            { status: 500 }
          );
        case "ParseError":
          return HttpServerResponse.json(
            { error: "Invalid request body" },
            { status: 400 }
          );
        case "PipelineChainError":
        case "PipelineIntermediateReadError":
        case "PipelineOutputWriteError":
        case "PipelinePassError":
          // Transient pipeline errors — Cloud Tasks will retry on 5xx
          return HttpServerResponse.json(
            { error: message, tag },
            { status: 500 }
          );
        case "PipelineNotRegisteredError":
          // Permanent error — don't retry
          return HttpServerResponse.json(
            { error: message, tag },
            { status: 400 }
          );
        case "PipelineUnitAlreadyProcessedError":
          // Idempotent — already done, 200
          return HttpServerResponse.json(
            { message: "Already processed", tag },
            { status: 200 }
          );
        case "RequestError":
          return HttpServerResponse.json(
            { error: "Failed to read request body" },
            { status: 400 }
          );
        case "UnknownSourceError":
          return HttpServerResponse.json(
            { error: message, tag },
            { status: 400 }
          );
        case "WorkError":
          return HttpServerResponse.json(
            { error: message, tag },
            { status: 500 }
          );
      }
    }
    // Unknown error
    return HttpServerResponse.json(
      { error: "Internal server error", tag: "UnknownError" },
      { status: 500 }
    );
  })
);
