import { HttpServerResponse } from "@effect/platform";
import { getStatusSummary } from "@pokedojo/ingest-framework";
import { Effect } from "effect";

// --- Handler ---

export const statusHandler = Effect.gen(function* () {
  const status = yield* getStatusSummary;
  return yield* HttpServerResponse.json(status, { status: 200 });
}).pipe(
  Effect.catchAll((error) =>
    HttpServerResponse.json(
      { error: "Failed to fetch status", message: String(error) },
      { status: 500 },
    )
  ),
);
