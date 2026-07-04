import { HttpServerRequest, HttpServerResponse } from "@effect/platform";
import * as PlatformHeaders from "@effect/platform/Headers";
import { Effect, Option, Schema } from "effect";

import { WorkOrchestrator } from "../orchestration/index.js";
import { PipelineLayers } from "../pipeline/layers.js";
import { workPipelineUnit } from "../pipeline/pipeline-worker.js";

// --- Constants ---

/**
 * Cloud Tasks max attempts across all queues (configured in infra/ingest.ts).
 * Used to detect the final retry attempt via X-CloudTasks-TaskRetryCount header.
 */
const CLOUD_TASKS_MAX_ATTEMPTS = 3;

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

// --- Helpers ---

const extractErrorFields = (error: unknown): Record<string, string> => {
  const fields: Record<string, string> = {};
  if (error == null || typeof error !== "object") return fields;
  if ("_tag" in error) fields["error._tag"] = String(error._tag);
  if ("message" in error) fields["error.message"] = String(error.message);
  if ("operation" in error) fields["error.operation"] = String(error.operation);
  if ("source" in error) fields["error.source"] = String(error.source);
  if ("cause" in error && error.cause != null) fields["error.cause"] = String(error.cause);
  return fields;
};

// --- Handler ---

export const workHandler = Effect.gen(function* () {
  // Read Cloud Tasks retry metadata
  const request = yield* HttpServerRequest.HttpServerRequest;
  const headers = request.headers;
  const retryCountOption = PlatformHeaders.get(headers, "x-cloudtasks-taskretrycount");
  const retryCount = Option.isSome(retryCountOption) ? parseInt(retryCountOption.value, 10) : 0;
  const isLastAttempt = retryCount >= CLOUD_TASKS_MAX_ATTEMPTS - 1;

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
      Effect.withLogSpan("work.pipeline"),
    );
    return yield* HttpServerResponse.json(result, { status: 200 });
  }

  // Source work (existing behavior)
  const body = yield* Schema.decodeUnknown(SourceWorkBody)(raw);
  const orchestrator = yield* WorkOrchestrator;

  return yield* Effect.gen(function* () {
    const result = yield* orchestrator.work(
      body.source,
      body.runId,
      body.unit.id,
      body.unit.metadata ?? {},
      { isLastAttempt }
    );

    yield* Effect.logInfo("Work complete").pipe(
      Effect.annotateLogs({
        status: result.status,
        ...(result.rowsWritten != null && { rowsWritten: result.rowsWritten }),
        ...(result.error && { error: result.error }),
      }),
    );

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
    Effect.catchAll((error) => Effect.gen(function* () {
      yield* Effect.logError("Work failed").pipe(
        Effect.annotateLogs(extractErrorFields(error)),
      );

      const message = error && typeof error === "object" && "message" in error 
        ? String(error.message)
        : "Unknown error";
      const tag = error && typeof error === "object" && "_tag" in error ? String(error._tag) : "UnknownError";

      if (tag !== "UnknownError") {
        switch (tag) {
          case "FirestoreIndexMissingError":
          case "FirestoreNotFoundError":
          case "FirestorePermissionError":
          case "RunTrackerError":
            return yield* HttpServerResponse.json(
              { error: message, tag },
              { status: 500 }
            );
          case "ParseError":
            return yield* HttpServerResponse.json(
              { error: "Invalid request body" },
              { status: 400 }
            );
          case "PipelineChainError":
          case "PipelineIntermediateReadError":
          case "PipelineOutputWriteError":
          case "PipelinePassError":
            return yield* HttpServerResponse.json(
              { error: message, tag },
              { status: 500 }
            );
          case "PipelineNotRegisteredError":
            return yield* HttpServerResponse.json(
              { error: message, tag },
              { status: 400 }
            );
          case "PipelineUnitAlreadyProcessedError":
            return yield* HttpServerResponse.json(
              { message: "Already processed", tag },
              { status: 200 }
            );
          case "RequestError":
            return yield* HttpServerResponse.json(
              { error: "Failed to read request body" },
              { status: 400 }
            );
          case "UnknownSourceError":
            return yield* HttpServerResponse.json(
              { error: message, tag },
              { status: 400 }
            );
          case "WorkError":
            return yield* HttpServerResponse.json(
              { error: message, tag },
              { status: 500 }
            );
        }
      }
      // Unknown error
      return yield* HttpServerResponse.json(
        { error: "Internal server error", tag: "UnknownError" },
        { status: 500 }
      );
    })),
    Effect.catchAllDefect((defect) => {
      const message = defect instanceof Error
        ? `${defect.name}: ${defect.message}`
        : String(defect);
      const stack = defect instanceof Error ? defect.stack : undefined;
      return Effect.logError("Unhandled defect in work handler").pipe(
        Effect.annotateLogs({ defect: message, stack }),
        Effect.flatMap(() =>
          HttpServerResponse.json(
            { error: message, tag: "UnhandledDefect" },
            { status: 500 }
          )
        ),
      );
    }),
    // Annotations AFTER catches — they wrap everything including error paths
    Effect.annotateLogs({
      mode: "work",
      retryCount,
      runId: body.runId,
      source: body.source,
      unitId: body.unit.id,
    }),
    Effect.withLogSpan("work.handler"),
  );
}).pipe(
  // Outer catch for body parse errors (before we know source/runId)
  Effect.catchAll((error) => {
    const message = error && typeof error === "object" && "message" in error
      ? String(error.message)
      : "Unknown error";
    const tag = error && typeof error === "object" && "_tag" in error ? String(error._tag) : "UnknownError";
    if (tag === "ParseError" || tag === "RequestError") {
      return HttpServerResponse.json(
        { error: "Invalid request body" },
        { status: 400 }
      );
    }
    return Effect.logError("Work handler error (pre-parse)").pipe(
      Effect.annotateLogs(extractErrorFields(error)),
      Effect.flatMap(() =>
        HttpServerResponse.json(
          { error: message, tag },
          { status: 500 }
        )
      ),
    );
  }),
);
