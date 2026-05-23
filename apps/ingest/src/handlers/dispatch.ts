import { HttpServerRequest, HttpServerResponse } from "@effect/platform";
import { Effect, Schema } from "effect";

import { discoverCards } from "../services/card-sync.js";
import { Dispatcher } from "../services/dispatcher.js";

// --- Request Schema ---

const DispatchBody = Schema.Struct({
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

  // Discover all card work units
  const units = yield* discoverCards();

  // Dispatch to workers (local or cloud)
  const dispatcher = yield* Dispatcher;
  const result = yield* dispatcher.dispatch(body.source, units);

  return yield* HttpServerResponse.json({
    dispatched: result.dispatched,
    discovered: units.length,
    errors: result.errors.slice(0, 10),
    failed: result.failed,
    source: body.source,
  });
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
