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
      Effect.withLogSpan("dispatch.pipeline"),
    );
    return yield* HttpServerResponse.json(result, { status: 200 });
  }

  // Source dispatch (existing behavior)
  const body = yield* Schema.decodeUnknown(SourceDispatchBody)(raw);
  const orchestrator = yield* DispatchOrchestrator;

  return yield* Effect.gen(function* () {
    const result = yield* orchestrator.dispatch(body.source, body.params ?? {});

    yield* Effect.logInfo("Dispatch complete").pipe(
      Effect.annotateLogs({
        discovered: result.discovered,
        dispatched: result.dispatched,
        failed: result.failed,
        runId: result.runId,
      }),
    );

    return yield* HttpServerResponse.json(
      {
        discovered: result.discovered,
        dispatched: result.dispatched,
        failed: result.failed,
        runId: result.runId,
        source: body.source,
      },
      { status: 200 }
    );
  }).pipe(
    Effect.catchAll((error) => {
      const message = error && typeof error === "object" && "message" in error 
        ? String(error.message)
        : "Unknown error";

      const logError = Effect.logError("Dispatch failed").pipe(
        Effect.annotateLogs(extractErrorFields(error)),
      );

      if (error && typeof error === "object" && "_tag" in error) {
        const tag = String(error._tag);
        switch (tag) {
          case "DiscoverError":
            return logError.pipe(Effect.flatMap(() =>
              HttpServerResponse.json({ error: message, tag }, { status: 502 })
            ));
          case "FirestoreIndexMissingError":
          case "FirestoreNotFoundError":
          case "FirestorePermissionError":
          case "RunTrackerError":
            return logError.pipe(Effect.flatMap(() =>
              HttpServerResponse.json({ error: message, tag }, { status: 500 })
            ));
          case "PipelineInputReadError":
          case "PipelineNotRegisteredError":
            return logError.pipe(Effect.flatMap(() =>
              HttpServerResponse.json({ error: message, tag }, { status: 400 })
            ));
          case "SourceMutexError":
            return Effect.logWarning("Dispatch blocked — source already running").pipe(
              Effect.annotateLogs(extractErrorFields(error)),
              Effect.flatMap(() =>
                HttpServerResponse.json(
                  { error: message, tag },
                  { headers: { "Retry-After": "600" }, status: 429 }
                )
              ),
            );
          case "UnknownSourceError":
            return logError.pipe(Effect.flatMap(() =>
              HttpServerResponse.json({ error: message, tag }, { status: 400 })
            ));
        }
      }
      // Unknown error
      return logError.pipe(Effect.flatMap(() =>
        HttpServerResponse.json(
          { error: "Internal server error", tag: "UnknownError" },
          { status: 500 }
        )
      ));
    }),
    Effect.catchAllDefect((defect) => {
      const message = defect instanceof Error
        ? `${defect.name}: ${defect.message}`
        : String(defect);
      const stack = defect instanceof Error ? defect.stack : undefined;
      return Effect.logError("Unhandled defect in dispatch handler").pipe(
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
    Effect.annotateLogs({ mode: "dispatch", source: body.source }),
    Effect.withLogSpan("dispatch.handler"),
  );
}).pipe(
  // Outer catch for body parse errors (before we know source)
  Effect.catchAll((error) => {
    const message = error && typeof error === "object" && "message" in error
      ? String(error.message)
      : "Unknown error";
    const tag = error && typeof error === "object" && "_tag" in error ? String(error._tag) : "UnknownError";
    if (tag === "ParseError" || tag === "RequestError") {
      return HttpServerResponse.json(
        { error: "Invalid request body. Expected { source: string, params?: object } or { pipeline: string, params?: object }" },
        { status: 400 }
      );
    }
    return Effect.logError("Dispatch handler error (pre-parse)").pipe(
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
