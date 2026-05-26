import { HttpServerRequest, HttpServerResponse } from "@effect/platform";
import { Effect, Schema } from "effect";

import { DispatchOrchestrator } from "../orchestration/index.js";

// --- Request Schema ---

const DispatchBody = Schema.Struct({
  params: Schema.optional(Schema.Record({ key: Schema.String, value: Schema.Unknown })),
  source: Schema.String,
});

// --- Handler ---

export const dispatchHandler = Effect.gen(function* () {
  const body = yield* HttpServerRequest.schemaBodyJson(DispatchBody);

  const orchestrator = yield* DispatchOrchestrator;
  const result = yield* orchestrator.dispatch(body.source, body.params ?? {});

  const responseBody = {
    discovered: result.discovered,
    dispatched: result.dispatched,
    failed: result.failed,
    runId: result.runId,
    source: body.source,
  };

  // Return 200 for success (even if zero discovered or partial failures)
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
            { error: "Invalid request body. Expected { source: string, params?: object }" },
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
            { status: 409 }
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
  })
);
