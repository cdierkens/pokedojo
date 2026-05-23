import { HttpServerRequest, HttpServerResponse } from "@effect/platform";
import { Effect, Schema } from "effect";

import type { WorkUnit } from "@pokedojo/ingest-framework/src/types.js";

import { fetchAndLoad } from "../services/card-sync.js";

// --- Request Schema ---

const WorkBody = Schema.Struct({
  source: Schema.String,
  unit: Schema.Struct({
    id: Schema.String,
    metadata: Schema.optional(Schema.Record({ key: Schema.String, value: Schema.Unknown })),
  }),
});

// --- Handler ---

export const workHandler = Effect.gen(function* () {
  const body = yield* HttpServerRequest.schemaBodyJson(WorkBody);

  if (body.source !== "tcgdex-cards") {
    return yield* HttpServerResponse.json(
      { error: `Unknown source: ${body.source}` },
      { status: 400 }
    );
  }

  const unit: WorkUnit = {
    id: body.unit.id,
    metadata: body.unit.metadata,
  };

  const result = yield* fetchAndLoad(unit);

  return yield* HttpServerResponse.json({
    cardId: result.cardId,
    outputCount: result.outputs.length,
    status: "ok",
  });
}).pipe(
  Effect.catchTags({
    FetchError: (e: { message: string }) =>
      HttpServerResponse.json({ error: e.message, tag: "FetchError" }, { status: 502 }),
    TransformError: (e: { message: string }) =>
      HttpServerResponse.json({ error: e.message, tag: "TransformError" }, { status: 422 }),
    LoadError: (e: { message: string }) =>
      HttpServerResponse.json({ error: e.message, tag: "LoadError" }, { status: 500 }),
    FirestorePermissionError: (e: { message: string }) =>
      HttpServerResponse.json({ error: e.message, tag: "FirestorePermissionError" }, { status: 403 }),
    ParseError: () =>
      HttpServerResponse.json(
        { error: "Invalid request body. Expected { source: string, unit: { id, metadata? } }" },
        { status: 400 }
      ),
    RequestError: () =>
      HttpServerResponse.json({ error: "Failed to read request body" }, { status: 400 }),
  })
);
