import { HttpServerRequest, HttpServerResponse } from "@effect/platform";
import { Effect, Schema } from "effect";

import { WorkOrchestrator } from "../orchestration/index.js";

// --- Request Schema ---

const WorkBody = Schema.Struct({
  source: Schema.String,
  runId: Schema.String,
  unit: Schema.Struct({
    id: Schema.String,
    metadata: Schema.optional(Schema.Record({ key: Schema.String, value: Schema.Unknown })),
  }),
});

// --- Handler ---

export const workHandler = Effect.gen(function* () {
  const body = yield* HttpServerRequest.schemaBodyJson(WorkBody);

  const orchestrator = yield* WorkOrchestrator;
  const result = yield* orchestrator.work(
    body.source,
    body.runId,
    body.unit.id,
    body.unit.metadata ?? {}
  );

  // 200 for success (even if already processed or permanently failed)
  return yield* HttpServerResponse.json(
    {
      unitId: result.unitId,
      status: result.status,
      rowsWritten: result.rowsWritten,
      error: result.error,
    },
    { status: 200 }
  );
}).pipe(
  Effect.catchAll((error) => {
    const message = error && typeof error === "object" && "message" in error 
      ? String(error.message)
      : "Unknown error";
    
    if (error && typeof error === "object" && "_tag" in error) {
      const tag = String(error._tag);
      switch (tag) {
        case "WorkError":
          // WorkError means transient failure - Cloud Tasks will retry on 5xx
          return HttpServerResponse.json(
            { error: message, tag },
            { status: 500 }
          );
        case "RunTrackerError":
        case "FirestoreIndexMissingError":
        case "FirestoreNotFoundError":
        case "FirestorePermissionError":
          // Tracker errors are transient (Firestore contention)
          return HttpServerResponse.json(
            { error: message, tag },
            { status: 500 }
          );
        case "UnknownSourceError":
          // Unknown source = permanent error, don't retry
          return HttpServerResponse.json(
            { error: message, tag },
            { status: 400 }
          );
        case "ParseError":
          return HttpServerResponse.json(
            { error: "Invalid request body. Expected { source, runId, unit: { id, metadata? } }" },
            { status: 400 }
          );
        case "RequestError":
          return HttpServerResponse.json(
            { error: "Failed to read request body" },
            { status: 400 }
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
