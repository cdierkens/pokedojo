import type { Source } from "@pokedojo/ingest-framework/src/source.js";

import {
  RunCompletion,
  RunStore,
  UnitTracker,
  WorkError,
} from "@pokedojo/ingest-framework";
import { Effect, Layer } from "effect";
import { describe, expect, it } from "vitest";

import { makeSourceRegistry } from "../sources/registry.js";
import { WorkOrchestrator, WorkOrchestratorLive } from "./work-orchestrator.js";

function makeLayers(opts: {
  work: Source["work"];
}) {
  const markRunCompleteCalls: string[] = [];
  const transitions: { rowsWritten?: number; status: string }[] = [];
  const source: Source = {
    discover: () => Effect.die("not used"),
    displayName: "PokéGym",
    name: "pokegym-articles",
    work: opts.work,
  };

  return {
    layers: Layer.mergeAll(
      makeSourceRegistry({ "pokegym-articles": source }),
      Layer.succeed(
        RunCompletion,
        RunCompletion.of({
          completeRun: () => Effect.void,
          markRunComplete: (runId) =>
            Effect.sync(() => {
              markRunCompleteCalls.push(runId);
            }),
        }),
      ),
      Layer.succeed(
        RunStore,
        RunStore.of({
          createCompletedRun: () => Effect.die("not used"),
          failRun: () => Effect.void,
          findStaleRuns: () => Effect.succeed([]),
          getLastCompletedRun: () => Effect.succeed(null),
          getLastRun: () => Effect.succeed(null),
          getRecentRuns: () => Effect.succeed([]),
          getRun: () => Effect.succeed(null),
          listSucceededUnitIds: () => Effect.succeed([]),
          markRunDispatched: () => Effect.void,
          setRunMetadata: () => Effect.void,
          setTotalDispatched: () => Effect.void,
          startRun: () => Effect.die("not used"),
          startRunWithParams: () => Effect.die("not used"),
        }),
      ),
      Layer.succeed(
        UnitTracker,
        UnitTracker.of({
          claimUnit: () => Effect.succeed({ outcome: "claimed" }),
          createUnits: () => Effect.void,
          getUnitStatus: () => Effect.succeed("pending"),
          markEnqueueFailures: () => Effect.void,
          transitionUnit: (_runId, _unitId, result) =>
            Effect.sync(() => {
              transitions.push({
                rowsWritten: result.rowsWritten,
                status: result.status,
              });
              return { isComplete: true };
            }),
        }),
      ),
    ),
    markRunCompleteCalls,
    transitions,
  };
}

describe("WorkOrchestrator", () => {
  it("completes the run when the final unit succeeds", async () => {
    const { layers, markRunCompleteCalls, transitions } = makeLayers({
      work: () => Effect.succeed({ rowsWritten: 2 }),
    });

    const result = await Effect.runPromise(
      Effect.gen(function* () {
        const svc = yield* WorkOrchestrator;
        return yield* svc.work("pokegym-articles", "run-1", "unit-1", {});
      }).pipe(
        Effect.provide(WorkOrchestratorLive),
        Effect.provide(layers),
      ),
    );

    expect(result.status).toBe("succeeded");
    expect(transitions).toEqual([{ rowsWritten: 2, status: "succeeded" }]);
    expect(markRunCompleteCalls).toEqual(["run-1"]);
  });

  it("completes the run when the final unit fails", async () => {
    const { layers, markRunCompleteCalls, transitions } = makeLayers({
      work: () => Effect.fail(new WorkError("source rejected the unit")),
    });

    const result = await Effect.runPromise(
      Effect.gen(function* () {
        const svc = yield* WorkOrchestrator;
        return yield* svc.work("pokegym-articles", "run-1", "unit-1", {});
      }).pipe(
        Effect.provide(WorkOrchestratorLive),
        Effect.provide(layers),
      ),
    );

    expect(result.status).toBe("failed");
    expect(transitions).toEqual([{ rowsWritten: undefined, status: "failed" }]);
    expect(markRunCompleteCalls).toEqual(["run-1"]);
  });
});
