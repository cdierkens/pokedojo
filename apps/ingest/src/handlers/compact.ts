import { HttpServerResponse } from "@effect/platform";
import { Effect } from "effect";

import { BigQueryClientLive } from "../bigquery/client.js";
import { compactConfiguredRawItems } from "../bigquery/compact.js";

/** POST /compact — daily raw_items compaction (Cloud Scheduler). */
export const compactHandler = compactConfiguredRawItems.pipe(
  Effect.map((result) => ({ body: result, status: result.duplicatesRemaining === 0 ? 200 : 500 })),
  Effect.catchAll((error) =>
    Effect.logError("Compaction failed").pipe(
      Effect.annotateLogs({ "error._tag": error._tag, "error.message": error.message }),
      Effect.as({ body: { error: error.message, tag: error._tag }, status: 500 }),
    ),
  ),
  Effect.flatMap(({ body, status }) => HttpServerResponse.json(body, { status })),
  Effect.provide(BigQueryClientLive),
  Effect.annotateLogs({ mode: "compact" }),
  Effect.withLogSpan("compact.handler"),
);
