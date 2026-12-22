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

import { EnqueueError } from "../errors.js";
import { Dispatcher, type DispatchResult } from "../services/dispatcher.js";
import { makeSourceRegistry } from "../sources/registry.js";
import { DispatchOrchestrator, DispatchOrchestratorLive } from "./dispatch-orchestrator.js";

function buildLayers(opts: {
  discover: Source["discover"];
  dispatch?: (
    source: string,
    runId: string,
    units: readonly { readonly id: string }[],
  ) => Effect.Effect<DispatchResult, EnqueueError>;
  lastCompletedRun?: IngestRun | null;
  lastCompletedRunWithWatermark?: IngestRun | null;
  sourceName?: string;
}) {
  const sourceName = opts.sourceName ?? "tcgdex";
  const source: Source = {
    discover: opts.discover,
    displayName: "TCGdex",
    name: sourceName,
    work: (): Effect.Effect<WorkResult, never> => Effect.die("work not used"),
  };

  const failCalls: string[][] = [];
  const failRun = (_runId: string, errors: readonly string[]) =>
    Effect.sync(() => {
      failCalls.push([...errors]);
    });
  const markCompleteCalls: {
    runId: string;
    watermark?: Record<string, unknown>;
  }[] = [];
  const lastCompletedRun = opts.lastCompletedRun ?? null;
  const lastCompletedRunWithWatermark =
    opts.lastCompletedRunWithWatermark ?? null;

  const layers = Layer.mergeAll(
    makeSourceRegistry({ [sourceName]: source }),
    Layer.succeed(
      SourceMutex,
      SourceMutex.of({
        failRun,
        getActiveRun: () => Effect.succeed(null),
        startRunAtomic: () => Effect.succeed(makeRun({ source: sourceName })),
      }),
    ),
    Layer.succeed(
      RunStore,
      RunStore.of({
        createCompletedRun: () => Effect.succeed(makeRun({ source: sourceName })),
        failRun,
        findStaleRuns: () => Effect.succeed([]),
        getLastCompletedRun: () => Effect.succeed(lastCompletedRun),
        getLastCompletedRunWithWatermark: () =>
          Effect.succeed(lastCompletedRunWithWatermark),
        getLastRun: () => Effect.succeed(null),
        getRecentRuns: () => Effect.succeed([]),
        getRun: () => Effect.succeed(null),
        listSucceededUnitIds: () => Effect.succeed([]),
        markRunDispatched: () => Effect.void,
        setRunMetadata: () => Effect.void,
        setTotalDispatched: () => Effect.void,
        startRun: () => Effect.succeed(makeRun({ source: sourceName })),
        startRunWithParams: () => Effect.succeed(makeRun({ source: sourceName })),
      }),
    ),
    Layer.succeed(
      RunCompletion,
      RunCompletion.of({
        completeRun: () => Effect.void,
        markRunComplete: (runId, watermark) =>
          Effect.sync(() => {
            markCompleteCalls.push({ runId, watermark });
          }),
      }),
    ),
    Layer.succeed(
      UnitTracker,
      UnitTracker.of({
        claimUnit: () => Effect.die("not used"),
        createUnits: () => Effect.void,
        getUnitStatus: () => Effect.die("not used"),
        markEnqueueFailures: () => Effect.void,
        transitionUnit: () => Effect.die("not used"),
      }),
    ),
    Layer.succeed(
      Dispatcher,
      Dispatcher.of({
        dispatch: opts.dispatch ?? (() => Effect.die("dispatch not used")),
      }),
    ),
    Layer.succeed(
      BatchLoader,
      BatchLoader.of({
        loadItems: () => Effect.die("loadItems not used"),
      }),
    ),
  );

  return { failCalls, layers, markCompleteCalls };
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

  it("completes the run when discovery finds no units", async () => {
    const { layers, markCompleteCalls } = buildLayers({
      discover: () => Effect.succeed([]),
    });

    const result = await Effect.runPromise(
      Effect.gen(function* () {
        const svc = yield* DispatchOrchestrator;
        return yield* svc.dispatch("tcgdex", {});
      }).pipe(
        Effect.provide(DispatchOrchestratorLive),
        Effect.provide(layers),
      ),
    );

    expect(result.discovered).toBe(0);
    expect(markCompleteCalls).toEqual([{ runId: "tcgdex-run", watermark: undefined }]);
  });

  it("completes the run when enqueueing fails", async () => {
    const { layers, markCompleteCalls } = buildLayers({
      discover: () =>
        Effect.succeed([{ id: "unit-1", metadata: {} }]),
      dispatch: () =>
        Effect.fail(new EnqueueError({ message: "queue unavailable" })),
    });

    const result = await Effect.runPromise(
      Effect.gen(function* () {
        const svc = yield* DispatchOrchestrator;
        return yield* svc.dispatch("tcgdex", {});
      }).pipe(
        Effect.provide(DispatchOrchestratorLive),
        Effect.provide(layers),
      ),
    );

    expect(result.dispatched).toBe(0);
    expect(result.failed).toBe(1);
    expect(markCompleteCalls).toEqual([{ runId: "tcgdex-run", watermark: undefined }]);
  });

  it("uses the last watermarked completed run for discovery and empty-run watermark preservation", async () => {
    const watermark = {
      processedIds: ["old"],
      syncedAt: "2026-01-01T00:00:00.000Z",
    };
    const olderRun = makeRun({
      id: "older-watermarked-run",
      status: "completed",
      watermark,
    });
    const newerSweptRun = makeRun({
      id: "newer-swept-run",
      status: "completed_with_errors",
      watermark: undefined,
    });
    const seenLastRuns: (IngestRun | null)[] = [];
    const { layers, markCompleteCalls } = buildLayers({
      discover: (ctx) => {
        seenLastRuns.push(ctx.lastRun);
        return Effect.succeed([]);
      },
      lastCompletedRun: newerSweptRun,
      lastCompletedRunWithWatermark: olderRun,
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

    expect(result._tag).toBe("Right");
    expect(seenLastRuns).toHaveLength(1);
    expect(seenLastRuns[0]?.id).toBe("older-watermarked-run");
    expect(seenLastRuns[0]?.watermark).toEqual(watermark);
    expect(markCompleteCalls).toEqual([{ runId: "tcgdex-run", watermark }]);
  });
});
