import type { IngestRun, Source, WorkResult } from "@pokedojo/ingest-framework";

import {
  BatchLoader,
  DiscoverError,
  RunCompletion,
  RunStore,
  SourceMutex,
  UnitTracker,
} from "@pokedojo/ingest-framework";
import { Effect, Layer } from "effect";
import { describe, expect, it } from "vitest";

import { Dispatcher } from "../services/dispatcher.js";
import { makeSourceRegistry } from "../sources/registry.js";
import { DispatchOrchestrator, DispatchOrchestratorLive } from "./dispatch-orchestrator.js";

function buildLayers(opts: { discover: Source["discover"] }) {
  const source: Source = {
    discover: opts.discover,
    displayName: "TCGdex",
    name: "tcgdex",
    work: (): Effect.Effect<WorkResult, never> => Effect.die("work not used"),
  };

  const failCalls: string[][] = [];
  const failRun = (_runId: string, errors: readonly string[]) =>
    Effect.sync(() => {
      failCalls.push([...errors]);
    });

  const layers = Layer.mergeAll(
    makeSourceRegistry({ tcgdex: source }),
    Layer.succeed(
      SourceMutex,
      SourceMutex.of({
        failRun,
        getActiveRun: () => Effect.succeed(null),
        startRunAtomic: () => Effect.succeed(makeRun()),
      }),
    ),
    Layer.succeed(
      RunStore,
      RunStore.of({
        createCompletedRun: () => Effect.succeed(makeRun()),
        failRun,
        findStaleRuns: () => Effect.succeed([]),
        getLastCompletedRun: () => Effect.succeed(null),
        getLastCompletedRunWithWatermark: () => Effect.succeed(null),
        getLastRun: () => Effect.succeed(null),
        getLatestRun: () => Effect.succeed(null),
        getRun: () => Effect.succeed(null),
        listSucceededUnitIds: () => Effect.succeed([]),
        markRunDispatched: () => Effect.void,
        setRunMetadata: () => Effect.void,
        setTotalDispatched: () => Effect.void,
        startRun: () => Effect.succeed(makeRun()),
        startRunWithParams: () => Effect.succeed(makeRun()),
      }),
    ),
    Layer.succeed(RunCompletion, RunCompletion.of({
      completeRun: () => Effect.void,
      markRunComplete: () => Effect.void,
    })),
    Layer.succeed(UnitTracker, UnitTracker.of({
      claimUnit: () => Effect.die("not used"),
      createUnits: () => Effect.void,
      getUnitStatus: () => Effect.die("not used"),
      markEnqueueFailures: () => Effect.void,
      transitionUnit: () => Effect.die("not used"),
    })),
    Layer.succeed(Dispatcher, Dispatcher.of({
      dispatch: () => Effect.die("dispatch not used"),
    })),
    Layer.succeed(BatchLoader, BatchLoader.of({
      loadItems: () => Effect.die("loadItems not used"),
    })),
  );

  return { failCalls, layers };
}

function makeRun(overrides: Partial<IngestRun> = {}): IngestRun {
  return {
    completedAt: null,
    errors: [],
    id: "tcgdex-run",
    itemsFailed: 0,
    itemsProcessed: 0,
    source: "tcgdex",
    startedAt: new Date(),
    status: "dispatching",
    ...overrides,
  };
}

describe("DispatchOrchestrator.dispatch", () => {
  it("records the real discover error on the run instead of a generic message", async () => {
    const { failCalls, layers } = buildLayers({
      discover: () =>
        Effect.fail(new DiscoverError({ message: "Failed to discover cards: fetch failed", source: "tcgdex" })),
    });

    const result = await Effect.runPromise(
      Effect.gen(function* () {
        const svc = yield* DispatchOrchestrator;
        return yield* svc.dispatch("tcgdex", {}).pipe(Effect.either);
      }).pipe(
        Effect.provide(DispatchOrchestratorLive),
        Effect.provide(layers),
      ),
    );

    expect(result._tag).toBe("Left");
    expect(failCalls).toHaveLength(1);
    const recorded = failCalls[0]?.join("; ") ?? "";
    expect(recorded).toContain("DiscoverError");
    expect(recorded).toContain("fetch failed");
    expect(recorded).not.toContain("Dispatch fiber crashed before completion");
  });
});
