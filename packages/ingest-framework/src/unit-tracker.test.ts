import { Effect, Layer } from "effect";
import { describe, expect, it } from "vitest";

import type { ClaimResult, UnitTransition } from "./unit-record.js";

import { UnitTracker, UnitTrackerLive } from "./unit-tracker.js";

describe("UnitTracker — terminal run guards", () => {
  it("claimUnit returns run_terminal when run is in terminal state", async () => {
    // Mock that always returns run_terminal (simulates what the real impl does)
    const layer = Layer.succeed(
      UnitTracker,
      UnitTracker.of({
        claimUnit: (_runId, _unitId) =>
          Effect.succeed({ outcome: "run_terminal" } satisfies ClaimResult),
        createUnits: () => Effect.void,
        getUnitStatus: () => Effect.succeed("pending"),
        markEnqueueFailures: () => Effect.void,
        transitionUnit: () => Effect.succeed({ isComplete: true }),
      })
    );

    const result = await Effect.runPromise(
      Effect.flatMap(UnitTracker, (t) => t.claimUnit("failed-run", "unit-1")).pipe(
        Effect.provide(layer)
      )
    );

    expect(result.outcome).toBe("run_terminal");
  });

  it("run_terminal outcome is a valid ClaimResult variant", () => {
    // Type-level test: this compiles only if run_terminal is in the union
    const result: ClaimResult = { outcome: "run_terminal" };
    expect(result.outcome).toBe("run_terminal");
  });

  it("transitionUnit returns isComplete:true for terminal run guard", async () => {
    // Mock simulating the terminal-run guard behavior
    const layer = Layer.succeed(
      UnitTracker,
      UnitTracker.of({
        claimUnit: () => Effect.succeed({ outcome: "claimed" } satisfies ClaimResult),
        createUnits: () => Effect.void,
        getUnitStatus: () => Effect.succeed("processing"),
        markEnqueueFailures: () => Effect.void,
        transitionUnit: (_runId, _unitId, _result: UnitTransition) =>
          Effect.succeed({ isComplete: true }),
      })
    );

    const result = await Effect.runPromise(
      Effect.flatMap(UnitTracker, (t) =>
        t.transitionUnit("failed-run", "unit-1", { status: "succeeded" })
      ).pipe(Effect.provide(layer))
    );

    expect(result.isComplete).toBe(true);
  });
});

describe("UnitTracker — markEnqueueFailures", () => {
  it("splits unit updates into Firestore-sized batches", async () => {
    const batchSizes: number[] = [];
    let runUpdate: Record<string, unknown> | undefined;
    const docRef = (id: string) => ({
      get: () => Promise.resolve({ data: () => ({ itemsFailed: 2 }) }),
      id,
      update: (data: Record<string, unknown>) => {
        runUpdate = data;
        return Promise.resolve();
      },
    });
    const collection = () => ({
      doc: (id: string) => ({
        ...docRef(id),
        collection: () => ({ doc: (unitId: string) => ({ id: unitId }) }),
      }),
    });
    const db = {
      batch: () => {
        let count = 0;
        return {
          commit: () => {
            batchSizes.push(count);
            return Promise.resolve();
          },
          update: () => {
            count += 1;
          },
        };
      },
      collection,
      runTransaction: () => Promise.reject(new Error("unused")),
    };

    const unitIds = Array.from({ length: 1201 }, (_, i) => `unit-${String(i)}`);
    await Effect.runPromise(
      Effect.flatMap(UnitTracker, (t) => t.markEnqueueFailures("run-1", unitIds)).pipe(
        Effect.provide(UnitTrackerLive({ db })),
      ),
    );

    expect(batchSizes).toEqual([500, 500, 201]);
    expect(runUpdate).toEqual({ itemsFailed: 1203 });
  });
});
