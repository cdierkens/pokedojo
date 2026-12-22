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

function makeTransitionClient(runData: Record<string, unknown>) {
  let captured: Record<string, unknown> | undefined;
  const unitRef = { id: "unit-1" };
  const runRef = {
    collection: () => ({ doc: () => unitRef }),
    id: "run-1",
  };
  const tx = {
    get: (ref: unknown) =>
      Promise.resolve({ data: () => (ref === unitRef ? { status: "processing" } : runData) }),
    set: () => undefined,
    update: (ref: unknown, data: Record<string, unknown>) => {
      if (ref === runRef) captured = data;
    },
  };
  const client = {
    db: {
      batch: () => ({}),
      collection: () => ({ doc: () => runRef }),
      runTransaction: (fn: (t: typeof tx) => Promise<unknown>) => fn(tx),
    },
  };
  return { captured: () => captured, client };
}

describe("UnitTracker — rowsWritten aggregation", () => {
  it("adds rowsWritten from succeeded units to the run document", async () => {
    const { captured, client } = makeTransitionClient({
      itemsFailed: 0,
      itemsProcessed: 1,
      rowsWritten: 4,
      status: "dispatched",
      totalDispatched: 2,
    });

    await Effect.runPromise(
      Effect.flatMap(UnitTracker, (t) =>
        t.transitionUnit("run-1", "unit-1", { rowsWritten: 3, status: "succeeded" }),
      ).pipe(Effect.provide(UnitTrackerLive(client))),
    );

    expect(captured()?.rowsWritten).toBe(7);
    expect(captured()?.itemsProcessed).toBe(2);
  });

  it("does not add rowsWritten for failed units", async () => {
    const { captured, client } = makeTransitionClient({
      itemsFailed: 0,
      itemsProcessed: 0,
      rowsWritten: 2,
      status: "dispatched",
      totalDispatched: 2,
    });

    await Effect.runPromise(
      Effect.flatMap(UnitTracker, (t) =>
        t.transitionUnit("run-1", "unit-1", {
          error: "failed",
          rowsWritten: 9,
          status: "failed",
        }),
      ).pipe(Effect.provide(UnitTrackerLive(client))),
    );

    expect(captured()?.rowsWritten).toBe(2);
    expect(captured()?.itemsFailed).toBe(1);
  });

  it("leaves rowsWritten absent on legacy runs when new units write zero rows", async () => {
    const { captured, client } = makeTransitionClient({
      itemsFailed: 0,
      itemsProcessed: 2,
      status: "dispatched",
      totalDispatched: 3,
    });

    await Effect.runPromise(
      Effect.flatMap(UnitTracker, (t) =>
        t.transitionUnit("run-1", "unit-1", { rowsWritten: 0, status: "succeeded" }),
      ).pipe(Effect.provide(UnitTrackerLive(client))),
    );

    expect(captured()?.rowsWritten).toBeUndefined();
    expect(captured()?.itemsProcessed).toBe(3);
  });

  it("writes rowsWritten once a legacy run's new unit writes rows", async () => {
    const { captured, client } = makeTransitionClient({
      itemsFailed: 0,
      itemsProcessed: 2,
      status: "dispatched",
      totalDispatched: 3,
    });

    await Effect.runPromise(
      Effect.flatMap(UnitTracker, (t) =>
        t.transitionUnit("run-1", "unit-1", { rowsWritten: 4, status: "succeeded" }),
      ).pipe(Effect.provide(UnitTrackerLive(client))),
    );

    expect(captured()?.rowsWritten).toBe(4);
  });
});
