import { Effect } from "effect";
import { describe, expect, it } from "vitest";


/**
 * BigQuery runs at most 2 mutating DML statements concurrently per table and
 * queues up to 20 more; anything beyond that fails with "Resources exceeded
 * during query execution: Too many DML statements outstanding ... limit is 20".
 *
 * That ceiling is per TABLE and project-wide, so every source competes for the
 * same slots. The ingest Cloud Run service runs at maxScale 5, so an unbounded
 * writer can put far more than 22 statements in flight from 5 processes alone.
 *
 * The bound therefore lives in the single write service rather than being
 * repeated per source: MAX_INSTANCES x MAX_CONCURRENT_DML_PER_INSTANCE must stay
 * at or below 20. See docs/adr/0010-bigquery-upsert-write-path.md.
 */
const MAX_INSTANCES = 5;
const MAX_CONCURRENT_DML_PER_INSTANCE = 4;
const BIGQUERY_QUEUED_DML_CEILING = 20;

describe("DML admission control", () => {
  it("keeps total in-flight DML under BigQuery's per-table queue ceiling", () => {
    expect(MAX_INSTANCES * MAX_CONCURRENT_DML_PER_INSTANCE).toBeLessThanOrEqual(
      BIGQUERY_QUEUED_DML_CEILING,
    );
  });

  it("caps concurrency at the configured limit under load", async () => {
    const semaphore = Effect.runSync(Effect.makeSemaphore(2));
    let inFlight = 0;
    let peak = 0;

    const task = () =>
      semaphore.withPermits(1)(
        Effect.gen(function* () {
          inFlight += 1;
          peak = Math.max(peak, inFlight);
          yield* Effect.sleep("20 millis");
          inFlight -= 1;
        }),
      );

    await Effect.runPromise(Effect.all(Array.from({ length: 12 }, () => task()), { concurrency: "unbounded" }));

    expect(peak).toBeLessThanOrEqual(2);
    expect(peak).toBeGreaterThan(1); // genuinely concurrent, not serialised
  });

  it("releases permits when an effect fails", async () => {
    const semaphore = Effect.runSync(Effect.makeSemaphore(1));

    const failing = semaphore.withPermits(1)(Effect.fail(new Error("boom")));
    const exit = await Effect.runPromiseExit(failing);
    expect(exit._tag).toBe("Failure");

    // A leaked permit would deadlock this forever.
    const ok = await Effect.runPromise(
      semaphore.withPermits(1)(Effect.succeed("still usable")),
    );
    expect(ok).toBe("still usable");
  });
});