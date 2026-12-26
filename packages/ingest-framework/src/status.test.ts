import { Effect, Layer } from "effect";
import { describe, expect, it } from "vitest";

import type { IngestRun } from "./types.js";

import { RunStore } from "./run-store.js";
import { SourceMutex } from "./source-mutex.js";
import { getStatusSummary } from "./status.js";

function makeLayers(opts: {
  activeRun: IngestRun | null;
  lastRun: IngestRun | null;
  recentRuns?: readonly IngestRun[];
  recentRunsBySource?: Readonly<Record<string, readonly IngestRun[]>>;
}) {
  const runStore = Layer.succeed(
    RunStore,
    RunStore.of({
      createCompletedRun: () => Effect.succeed(makeRun()),
      failRun: () => Effect.void,
      findStaleRuns: () => Effect.succeed([]),
      // The status check uses recent runs including failures, not only the
      // last completed run. Keep this null so failures surface from recentRuns.
      getLastCompletedRun: () => Effect.succeed(null),
      getLastCompletedRunWithWatermark: () => Effect.succeed(null),
      getLastRun: () => Effect.succeed(null),
      getRecentRuns: (source) =>
        Effect.succeed(
          opts.recentRunsBySource?.[source] ??
            opts.recentRuns ??
            (opts.lastRun ? [opts.lastRun] : []),
        ),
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

  it("keeps a weekly source healthy between its weekly runs", async () => {
    const fiveDaysAgo = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000);
    const weeklyRun = makeRun({
      completedAt: fiveDaysAgo,
      itemsProcessed: 12,
      source: "limitless-meta",
      startedAt: new Date(fiveDaysAgo.getTime() - 60_000),
    });
    const summary = await Effect.runPromise(
      getStatusSummary.pipe(
        Effect.provide(makeLayers({ activeRun: null, lastRun: weeklyRun, recentRuns: [weeklyRun] })),
      ),
    );

    const meta = summary.sources.find((s) => s.source === "limitless-meta");
    expect(meta?.health).toBe("healthy");
    expect(meta?.output.state).toBe("healthy");
  });

  it("reports a weekly source stale after its cadence plus grace", async () => {
    const nineDaysAgo = new Date(Date.now() - 9 * 24 * 60 * 60 * 1000);
    const weeklyRun = makeRun({
      completedAt: nineDaysAgo,
      itemsProcessed: 12,
      source: "limitless-meta",
      startedAt: new Date(nineDaysAgo.getTime() - 60_000),
    });
    const summary = await Effect.runPromise(
      getStatusSummary.pipe(
        Effect.provide(makeLayers({ activeRun: null, lastRun: weeklyRun, recentRuns: [weeklyRun] })),
      ),
    );

    const meta = summary.sources.find((s) => s.source === "limitless-meta");
    expect(meta?.health).toBe("stale");
  });

  it("reports a source with sustained zero output as zero-output", async () => {
    const now = Date.now();
    const zeroRuns = [1, 2, 3].map((daysAgo) =>
      makeRun({
        completedAt: new Date(now - daysAgo * 24 * 60 * 60 * 1000),
        itemsProcessed: 0,
        source: "pokebeach-articles",
        startedAt: new Date(now - daysAgo * 24 * 60 * 60 * 1000 - 60_000),
      }),
    );
    const summary = await Effect.runPromise(
      getStatusSummary.pipe(
        Effect.provide(
          makeLayers({
            activeRun: null,
            lastRun: zeroRuns[0] ?? null,
            recentRunsBySource: { "pokebeach-articles": zeroRuns },
          }),
        ),
      ),
    );

    const pokebeach = summary.sources.find((s) => s.source === "pokebeach-articles");
    expect(pokebeach?.health).toBe("healthy");
    expect(pokebeach?.output.state).toBe("zero-output");
    expect(pokebeach?.output.consecutiveZeroRuns).toBe(3);
    expect(pokebeach?.output.lastOutputAt).toBeNull();
    expect(summary.summary.zeroOutput).toBe(1);
  });

  it("reports intentionally quiet sources as quiet instead of zero-output", async () => {
    const now = Date.now();
    const zeroRuns = [1, 2, 3].map((daysAgo) =>
      makeRun({
        completedAt: new Date(now - daysAgo * 24 * 60 * 60 * 1000),
        itemsProcessed: 0,
        source: "tcgdex",
        startedAt: new Date(now - daysAgo * 24 * 60 * 60 * 1000 - 60_000),
      }),
    );
    const summary = await Effect.runPromise(
      getStatusSummary.pipe(
        Effect.provide(
          makeLayers({ activeRun: null, lastRun: zeroRuns[0] ?? null, recentRuns: zeroRuns }),
        ),
      ),
    );

    const tcgdex = summary.sources.find((s) => s.source === "tcgdex");
    expect(tcgdex?.output.state).toBe("quiet");
  });

  it("gives weekly-output sources like rss-feeds a weekly output window", async () => {
    const now = Date.now();
    const lastOutputAt = new Date(now - 6 * 24 * 60 * 60 * 1000);
    const lastOutput = makeRun({
      completedAt: lastOutputAt,
      itemsProcessed: 4,
      source: "rss-feeds",
      startedAt: new Date(lastOutputAt.getTime() - 60_000),
      status: "completed",
    });
    const zeroRuns = [1, 2, 3, 4, 5].map((daysAgo) =>
      makeRun({
        completedAt: new Date(now - daysAgo * 24 * 60 * 60 * 1000),
        itemsProcessed: 0,
        source: "rss-feeds",
        startedAt: new Date(now - daysAgo * 24 * 60 * 60 * 1000 - 60_000),
        status: "completed",
      }),
    );
    const recentRuns = [...zeroRuns, lastOutput];
    const summary = await Effect.runPromise(
      getStatusSummary.pipe(
        Effect.provide(
          makeLayers({ activeRun: null, lastRun: zeroRuns[0] ?? null, recentRuns }),
        ),
      ),
    );

    const rss = summary.sources.find((s) => s.source === "rss-feeds");
    expect(rss?.health).toBe("healthy");
    expect(rss?.output.state).toBe("healthy");
    expect(rss?.output.lastOutputAt).toBe(lastOutputAt.toISOString());
    expect(rss?.output.consecutiveZeroRuns).toBe(5);
  });

  it("flags three consecutive zero runs before the age threshold is reached", async () => {
    const now = Date.now();
    const lastOutput = makeRun({
      completedAt: new Date(now - 71 * 60 * 60 * 1000),
      itemsProcessed: 5,
      source: "reddit-posts",
      startedAt: new Date(now - 71 * 60 * 60 * 1000 - 60_000),
      status: "completed",
    });
    const zeroRuns = [20, 40, 60].map((hoursAgo) =>
      makeRun({
        completedAt: new Date(now - hoursAgo * 60 * 60 * 1000),
        itemsProcessed: 0,
        source: "reddit-posts",
        startedAt: new Date(now - hoursAgo * 60 * 60 * 1000 - 60_000),
        status: "completed",
      }),
    );
    const recentRuns = [...zeroRuns, lastOutput];
    const summary = await Effect.runPromise(
      getStatusSummary.pipe(
        Effect.provide(
          makeLayers({ activeRun: null, lastRun: zeroRuns[0] ?? null, recentRuns }),
        ),
      ),
    );

    const reddit = summary.sources.find((s) => s.source === "reddit-posts");
    expect(reddit?.output.lastOutputAt).toBe(lastOutput.completedAt?.toISOString());
    expect(reddit?.output.consecutiveZeroRuns).toBe(3);
    expect(reddit?.output.state).toBe("zero-output");
  });

  it("reports zero-output when units succeeded but wrote zero rows", async () => {
    const now = Date.now();
    const zeroRowRuns = [1, 2, 3].map((daysAgo) =>
      makeRun({
        completedAt: new Date(now - daysAgo * 24 * 60 * 60 * 1000),
        itemsProcessed: 5,
        rowsWritten: 0,
        source: "tcgplayer-articles",
        startedAt: new Date(now - daysAgo * 24 * 60 * 60 * 1000 - 60_000),
      }),
    );
    const summary = await Effect.runPromise(
      getStatusSummary.pipe(
        Effect.provide(
          makeLayers({
            activeRun: null,
            lastRun: zeroRowRuns[0] ?? null,
            recentRuns: zeroRowRuns,
          }),
        ),
      ),
    );

    const tcgplayer = summary.sources.find((s) => s.source === "tcgplayer-articles");
    expect(tcgplayer?.output.state).toBe("zero-output");
  });

  it("reports pokegym-articles as quiet when stale", async () => {
    const now = Date.now();
    const zeroRuns = [1, 2, 3].map((daysAgo) =>
      makeRun({
        completedAt: new Date(now - daysAgo * 24 * 60 * 60 * 1000),
        itemsProcessed: 0,
        source: "pokegym-articles",
        startedAt: new Date(now - daysAgo * 24 * 60 * 60 * 1000 - 60_000),
      }),
    );
    const summary = await Effect.runPromise(
      getStatusSummary.pipe(
        Effect.provide(
          makeLayers({
            activeRun: null,
            lastRun: zeroRuns[0] ?? null,
            recentRunsBySource: { "pokegym-articles": zeroRuns },
          }),
        ),
      ),
    );

    const pokegym = summary.sources.find((s) => s.source === "pokegym-articles");
    expect(pokegym?.output.state).toBe("quiet");
    expect(pokegym?.output.consecutiveZeroRuns).toBe(3);
  });

  it("gives limitless-tournaments and limitless-decklists weekly output windows", async () => {
    const now = Date.now();
    for (const source of ["limitless-tournaments", "limitless-decklists"]) {
      const makeZeroRuns = (count: number) =>
        Array.from({ length: count }, (_, i) =>
          makeRun({
            completedAt: new Date(now - (i + 1) * 24 * 60 * 60 * 1000),
            itemsProcessed: 0,
            source,
            startedAt: new Date(now - (i + 1) * 24 * 60 * 60 * 1000 - 60_000),
          }),
        );

      const threeRuns = makeZeroRuns(3);
      const summaryThree = await Effect.runPromise(
        getStatusSummary.pipe(
          Effect.provide(
            makeLayers({
              activeRun: null,
              lastRun: threeRuns[0] ?? null,
              recentRunsBySource: { [source]: threeRuns },
            }),
          ),
        ),
      );
      const sourceThree = summaryThree.sources.find((s) => s.source === source);
      expect(sourceThree?.output.state).toBe("healthy");
      expect(sourceThree?.output.consecutiveZeroRuns).toBe(3);

      const fourteenRuns = makeZeroRuns(14);
      const summaryFourteen = await Effect.runPromise(
        getStatusSummary.pipe(
          Effect.provide(
            makeLayers({
              activeRun: null,
              lastRun: fourteenRuns[0] ?? null,
              recentRunsBySource: { [source]: fourteenRuns },
            }),
          ),
        ),
      );
      const sourceFourteen = summaryFourteen.sources.find((s) => s.source === source);
      expect(sourceFourteen?.output.state).toBe("zero-output");
      expect(sourceFourteen?.output.consecutiveZeroRuns).toBe(14);
    }
  });

  it("tracks every scheduled source, including the four previously missing ids", async () => {
    const summary = await Effect.runPromise(
      getStatusSummary.pipe(Effect.provide(makeLayers({ activeRun: null, lastRun: null }))),
    );

    const ids = summary.sources.map((s) => s.source);
    expect(ids).toHaveLength(16);
    expect(ids).not.toContain("twitter");
    expect(ids).toEqual(
      expect.arrayContaining([
        "limitless-play-decklists",
        "pokegym-articles",
        "rss-feeds",
        "youtube-creators",
      ]),
    );
  });
});
