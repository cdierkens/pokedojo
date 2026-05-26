import { HttpServerRequest, HttpServerResponse } from "@effect/platform";
import { Effect, Schema } from "effect";

import { discoverCards } from "../services/card-sync.js";
import { Dispatcher } from "../services/dispatcher.js";

// --- Request Schema ---

const DispatchBody = Schema.Struct({
  limit: Schema.optional(Schema.Number),
  setLimit: Schema.optional(Schema.Number),
  source: Schema.String,
});

// --- Handler ---

export const dispatchHandler = Effect.gen(function* () {
  const body = yield* HttpServerRequest.schemaBodyJson(DispatchBody);

  // For now, only "tcgdex-cards" is supported
  if (body.source !== "tcgdex-cards") {
    return yield* HttpServerResponse.json(
      { error: `Unknown source: ${body.source}` },
      { status: 400 }
    );
  }

  // Discover all card work units (setLimit caps how many sets to fetch)
  const allUnits = yield* discoverCards(body.setLimit);

  // Apply limit if specified (useful for test mode)
  const units = body.limit !== undefined ? allUnits.slice(0, body.limit) : allUnits;

  // Dispatch to workers (local or cloud)
  const dispatcher = yield* Dispatcher;
  const runId = `${body.source}-${Date.now()}`;
  const result = yield* dispatcher.dispatch(body.source, runId, units);

  const responseBody = {
    discovered: allUnits.length,
    dispatched: result.dispatched,
    errors: result.errors.slice(0, 10),
    failed: result.failed,
    limited: units.length,
    source: body.source,
  };

  // Return 207 (Multi-Status) if partial failure, 500 if total failure
  const status = result.failed === 0 ? 200
    : result.dispatched === 0 ? 500
    : 207;

  return yield* HttpServerResponse.json(responseBody, { status });
}).pipe(
  Effect.catchTags({
    DiscoverError: (e: { message: string }) =>
      HttpServerResponse.json({ error: e.message, tag: "DiscoverError" }, { status: 502 }),
    EnqueueError: (e: { message: string }) =>
      HttpServerResponse.json({ error: e.message, tag: "EnqueueError" }, { status: 500 }),
    ParseError: () =>
      HttpServerResponse.json({ error: "Invalid request body. Expected { source: string }" }, { status: 400 }),
    RequestError: () =>
      HttpServerResponse.json({ error: "Failed to read request body" }, { status: 400 }),
  })
);
