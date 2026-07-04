import { HttpServerResponse } from "@effect/platform";
import { StaleUnitSweeper } from "@pokedojo/ingest-framework";
import { Effect } from "effect";

export const sweepHandler = Effect.gen(function* () {
  const sweeper = yield* StaleUnitSweeper;
  const result = yield* sweeper.sweep();

  if (result.totalSwept > 0) {
    yield* Effect.logInfo("Sweep completed — stale units found").pipe(
      Effect.annotateLogs({
        runsAffected: result.runs.length,
        totalSwept: result.totalSwept,
      }),
    );
  }

  return yield* HttpServerResponse.json(result, { status: 200 });
}).pipe(
  Effect.catchAll((error) => {
    const message =
      error && typeof error === "object" && "message" in error
        ? String(error.message)
        : "Unknown error";
    const tag = error && typeof error === "object" && "_tag" in error
      ? String(error._tag)
      : "SweepError";
    return Effect.logError("Sweep failed").pipe(
      Effect.annotateLogs({ "error._tag": tag, "error.message": message }),
      Effect.flatMap(() =>
        HttpServerResponse.json(
          { error: message, tag },
          { status: 500 },
        ),
      ),
    );
  }),
  // Annotations AFTER catch — they wrap everything including error paths
  Effect.annotateLogs({ mode: "sweep" }),
  Effect.withLogSpan("sweep.handler"),
);
