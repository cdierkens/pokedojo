import { HttpServerResponse } from "@effect/platform";
import { StaleUnitSweeper } from "@pokedojo/ingest-framework";
import { Effect } from "effect";

export const sweepHandler = Effect.gen(function* () {
  const sweeper = yield* StaleUnitSweeper;
  const result = yield* sweeper.sweep();

  if (result.totalSwept > 0) {
    yield* Effect.logInfo("Sweep completed — stale units found").pipe(
      Effect.annotateLogs({
        mode: "sweep",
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
    return Effect.logError("Sweep failed").pipe(
      Effect.annotateLogs({ message }),
      Effect.flatMap(() =>
        HttpServerResponse.json(
          { error: message, tag: "SweepError" },
          { status: 500 },
        ),
      ),
    );
  }),
);
