import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import { BigQueryWriteError } from "./errors.js";
import { bqMergeRetrySchedule } from "./ingest.js";

/**
 * Batching the MERGE (ADR 0010) made writes larger and faster, which raised
 * concurrent DML pressure on `raw_items`. A production tcgdex run of 20,772
 * rows in 416 batched MERGEs lost one unit (0.24%) to
 * "Could not serialize access ... due to concurrent update" after exhausting
 * the old retry budget of 3 attempts.
 *
 * The fix is more attempts plus jitter: without jitter, writers that collide
 * retry in lockstep and collide again.
 */
// Production schedule, with the base delay shrunk so the test does not sleep.
const BQ_RETRY_SCHEDULE = bqMergeRetrySchedule("1 millis");

const attemptMerge = (failTimes: number) => {
  let attempts = 0;
  return Effect.suspend(() => {
    attempts += 1;
    return attempts <= failTimes
      ? Effect.fail(
          new BigQueryWriteError({
            message: "BigQuery MERGE failed: Could not serialize access to table due to concurrent update",
          }),
        )
      : Effect.succeed({ attempts });
  }).pipe(
    Effect.retry({
      schedule: BQ_RETRY_SCHEDULE,
      while: (e: BigQueryWriteError) => e.message.includes("Could not serialize access"),
    }),
  );
};

describe("BigQuery MERGE concurrency retry", () => {
  it("does not retry a success", async () => {
    const result = await Effect.runPromise(attemptMerge(0));
    expect(result.attempts).toBe(1);
  });

  it("recovers when contention clears within the retry budget", async () => {
    const result = await Effect.runPromise(attemptMerge(2));
    expect(result.attempts).toBe(3);
  });

  it("survives more collisions than the previous 3-attempt budget", async () => {
    // The production failure was 1 unit in 416 giving up after 3 retries.
    const result = await Effect.runPromise(attemptMerge(5));
    expect(result.attempts).toBe(6);
  });

  it("still fails once the budget is exhausted", async () => {
    const exit = await Effect.runPromise(Effect.exit(attemptMerge(99)));
    expect(exit._tag).toBe("Failure");
  });

  it("does not retry non-concurrency errors", async () => {
    let attempts = 0;
    const exit = await Effect.runPromise(
      Effect.exit(
        Effect.suspend(() => {
          attempts += 1;
          return Effect.fail(new BigQueryWriteError({ message: "invalid schema field" }));
        }).pipe(
          Effect.retry({
            schedule: BQ_RETRY_SCHEDULE,
            while: (e: BigQueryWriteError) => e.message.includes("Could not serialize access"),
          }),
        ),
      ),
    );
    expect(exit._tag).toBe("Failure");
    expect(attempts).toBe(1);
  });
});
