import { HttpServerRequest, HttpServerResponse } from "@effect/platform";
import { Effect, Schema } from "effect";

import { DispatchOrchestrator } from "../orchestration/index.js";
import { PipelineLayers } from "../pipeline/layers.js";
import { dispatchPipeline } from "../pipeline/pipeline-dispatcher.js";

// --- Request Schemas ---

const SourceDispatchBody = Schema.Struct({
  params: Schema.optional(Schema.Record({ key: Schema.String, value: Schema.Unknown })),
  source: Schema.String,
});

const PipelineDispatchBody = Schema.Struct({
  params: Schema.optional(Schema.Record({ key: Schema.String, value: Schema.Unknown })),
  pipeline: Schema.String,
});

// --- Handler ---

export const dispatchHandler = Effect.gen(function* () {
  // Read raw body to discriminate
  const raw = yield* HttpServerRequest.schemaBodyJson(
    Schema.Record({ key: Schema.String, value: Schema.Unknown }),
  );

  // Pipeline dispatch
  if ("pipeline" in raw && typeof raw.pipeline === "string") {
    const body = yield* Schema.decodeUnknown(PipelineDispatchBody)(raw);
    const result = yield* dispatchPipeline(body.pipeline, body.params ?? {}).pipe(
      Effect.provide(PipelineLayers),
      Effect.annotateLogs({ mode: "dispatch", pipeline: body.pipeline }),
    );
    return yield* HttpServerResponse.json(result, { status: 200 });
  }

  // Source dispatch (existing behavior)
  const body = yield* Schema.decodeUnknown(SourceDispatchBody)(raw);
  const orchestrator = yield* DispatchOrchestrator;
  const result = yield* orchestrator.dispatch(body.source, body.params ?? {}).pipe(
    Effect.annotateLogs({ mode: "dispatch", source: body.source }),
  );

  const responseBody = {
    discovered: result.discovered,
    dispatched: result.dispatched,
    failed: result.failed,
    runId: result.runId,
    source: body.source,
  };

  return yield* HttpServerResponse.json(responseBody, { status: 200 });
}).pipe(
  Effect.catchAll((error) => {
    const message = error && typeof error === "object" && "message" in error 
      ? String(error.message)
      : "Unknown error";
    
    if (error && typeof error === "object" && "_tag" in error) {
      const tag = String(error._tag);
      switch (tag) {
        case "DiscoverError":
          return HttpServerResponse.json(
            { error: message, tag },
            { status: 502 }
          );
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
            { error: "Invalid request body. Expected { source: string, params?: object } or { pipeline: string, params?: object }" },
            { status: 400 }
          );
        case "PipelineInputReadError":
        case "PipelineNotRegisteredError":
          return HttpServerResponse.json(
            { error: message, tag },
            { status: 400 }
          );
        case "RequestError":
          return HttpServerResponse.json(
            { error: "Failed to read request body" },
            { status: 400 }
          );
        case "SourceMutexError":
          return HttpServerResponse.json(
            { error: message, tag },
            { headers: { "Retry-After": "600" }, status: 429 }
          );
        case "UnknownSourceError":
          return HttpServerResponse.json(
            { error: message, tag },
            { status: 400 }
          );
      }
    }
    // Unknown error
    return HttpServerResponse.json(
      { error: "Internal server error", tag: "UnknownError" },
      { status: 500 }
    );
  }),
  Effect.catchAllDefect((defect) => {
    const message = defect instanceof Error
      ? `${defect.name}: ${defect.message}`
      : String(defect);
    const stack = defect instanceof Error ? defect.stack : undefined;
    return Effect.logError("Unhandled defect in dispatch handler", {
      defect: message,
      stack,
    }).pipe(
      Effect.flatMap(() =>
        HttpServerResponse.json(
          { error: message, tag: "UnhandledDefect" },
          { status: 500 }
        )
      ),
    );
  }),
);
