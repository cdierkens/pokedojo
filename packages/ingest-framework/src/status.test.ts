import { Effect, Layer } from "effect";
import { describe, expect, it } from "vitest";

import type { IngestRun } from "./types.js";

import { RunStore } from "./run-store.js";
import { SourceMutex } from "./source-mutex.js";
import { getStatusSummary } from "./status.js";

function makeLayers(opts: { activeRun: IngestRun | null; lastRun: IngestRun | null }) {
  const runStore = Layer.succeed(
    RunStore,
    RunStore.of({
      createCompletedRun: () => Effect.succeed(makeRun()),
      failRun: () => Effect.void,
      findStaleRuns: () => Effect.succeed([]),
      // The status check must use the latest run (incl. failures), not the last
      // completed one. Keep this null so "failed" runs can only surface via getLatestRun.
      getLastCompletedRun: () => Effect.succeed(null),
      getLastCompletedRunWithWatermark: () => Effect.succeed(null),
      getLastRun: () => Effect.succeed(null),
      getLatestRun: () => Effect.succeed(opts.lastRun),
      getRun: () => Effect.succeed(null),
      listSucceededUnitIds: () => Effect.succeed([]),
      markRunDispatched: () => Effect.void,
      setRunMetadata: () => Effect.void,
      setTotalDispatched: () => Effect.void,
      startRun: () => Effect.succeed(makeRun()),
      startRunWithParams: () => Effect.succeed(makeRun()),
    }),
  );
  const sourceMutex = Layer.succeed(
    SourceMutex,
    SourceMutex.of({
      failRun: () => Effect.void,
      getActiveRun: () => Effect.succeed(opts.activeRun),
      startRunAtomic: () => Effect.succeed(makeRun()),
    }),
  );
  return Layer.mergeAll(runStore, sourceMutex);
}

function makeRun(overrides: Partial<IngestRun> = {}): IngestRun {
  return {
    completedAt: new Date(),
    errors: [],
    id: "run-1",
    itemsFailed: 0,
    itemsProcessed: 0,
    source: "tcgdex",
    startedAt: new Date(),
    status: "completed",
    ...overrides,
  };
}

describe("getStatusSummary", () => {
  it("reports a source as failing when its latest run failed", async () => {
    const failedRun = makeRun({ errors: ["DiscoverError: fetch failed"], status: "failed" });
    const summary = await Effect.runPromise(
      getStatusSummary.pipe(Effect.provide(makeLayers({ activeRun: null, lastRun: failedRun }))),
    );

    const tcgdex = summary.sources.find((s) => s.source === "tcgdex");
    expect(tcgdex?.health).toBe("failing");
    expect(tcgdex?.lastRun?.status).toBe("failed");
  });

  it("reports a source as healthy when its latest run completed", async () => {
    const completedRun = makeRun({ status: "completed" });
    const summary = await Effect.runPromise(
      getStatusSummary.pipe(Effect.provide(makeLayers({ activeRun: null, lastRun: completedRun }))),
    );

    const tcgdex = summary.sources.find((s) => s.source === "tcgdex");
    expect(tcgdex?.health).toBe("healthy");
  });

  it("reports a source as running when it has an active run", async () => {
    const activeRun = makeRun({ completedAt: null, status: "running" });
    const summary = await Effect.runPromise(
      getStatusSummary.pipe(Effect.provide(makeLayers({ activeRun, lastRun: null }))),
    );

    const tcgdex = summary.sources.find((s) => s.source === "tcgdex");
    expect(tcgdex?.health).toBe("running");
  });
});
