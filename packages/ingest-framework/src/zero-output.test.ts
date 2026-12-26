import { Effect, HashMap, Logger, LogLevel } from "effect";
import { describe, expect, it } from "vitest";

import type { IngestFirestoreClient } from "./run-tracker-shared.js";

import { RunCompletion, RunCompletionLive } from "./run-completion.js";
import { reportZeroOutputForSource } from "./zero-output.js";

const NOW = new Date("2026-12-22T12:00:00.000Z");
const DAY_MS = 24 * 60 * 60 * 1000;

function captureLogs() {
  const entries: { annotations: Record<string, unknown>; message: string }[] = [];
  const logger = Logger.make(({ annotations, message }) => {
    const flat: Record<string, unknown> = {};
    for (const [k, v] of HashMap.toEntries(annotations)) flat[k] = v;
    entries.push({ annotations: flat, message: String(message) });
  });
  return { entries, logger };
}

function makeClient(opts: {
  failQuery?: boolean;
  recentRuns?: readonly Record<string, unknown>[];
  runData?: Record<string, unknown>;
}) {
  const captured: { update: null | Record<string, unknown> } = { update: null };
  const recentDocs = (opts.recentRuns ?? []).map((data, index) => ({
    data: () => data,
    id: `recent-${String(index)}`,
  }));
  const runData = opts.runData ?? {
    itemsFailed: 0,
    source: "pokebeach-articles",
    status: "dispatched",
  };

  const client: IngestFirestoreClient = {
    db: {
      batch: () => ({}),
      collection: () => ({
        doc: () => ({
          get: async () => ({ data: () => runData }),
          update: async (update: Record<string, unknown>) => {
            captured.update = update;
          },
        }),
        where: () => ({
          orderBy: () => ({
            limit: () => ({
              get: async () => {
                if (opts.failQuery) return Promise.reject(new Error("query failed"));
                return { docs: recentDocs };
              },
            }),
          }),
        }),
      }),
      runTransaction: async (
        fn: (tx: {
          get: (ref: unknown) => Promise<{ data: () => Record<string, unknown> }>;
          set: (ref: unknown, data: Record<string, unknown>) => void;
          update: (ref: unknown, update: Record<string, unknown>) => void;
        }) => Promise<void>,
      ) => {
        await fn({
          get: async () => ({ data: () => runData }),
          set: () => undefined,
          update: (_ref, update) => {
            captured.update = update;
          },
        });
      },
    },
  };

  return { captured, client };
}

function runDoc(opts: {
  daysAgo: number;
  itemsProcessed?: number;
  rowsWritten: number;
  source: string;
}) {
  const at = new Date(NOW.getTime() - opts.daysAgo * DAY_MS).toISOString();
  return {
    completedAt: at,
    errors: [],
    itemsFailed: 0,
    itemsProcessed: opts.itemsProcessed ?? 0,
    rowsWritten: opts.rowsWritten,
    source: opts.source,
    startedAt: at,
    status: "completed",
  };
}

describe("reportZeroOutputForSource", () => {
  it("logs a warning when required-output recent runs wrote zero rows", async () => {
    const logs = captureLogs();
    const { client } = makeClient({
      recentRuns: [
        runDoc({ daysAgo: 1, itemsProcessed: 5, rowsWritten: 0, source: "pokebeach-articles" }),
        runDoc({ daysAgo: 2, itemsProcessed: 5, rowsWritten: 0, source: "pokebeach-articles" }),
        runDoc({ daysAgo: 3, itemsProcessed: 5, rowsWritten: 0, source: "pokebeach-articles" }),
      ],
    });

    await Effect.runPromise(
      reportZeroOutputForSource(client, "pokebeach-articles", NOW).pipe(
        Effect.provide(Logger.replace(Logger.defaultLogger, logs.logger)),
        Logger.withMinimumLogLevel(LogLevel.Debug),
      ),
    );

    const warning = logs.entries.find((e) => e.message === "Source completed with zero output");
    expect(warning).toBeDefined();
    expect(warning?.annotations.source).toBe("pokebeach-articles");
    expect(warning?.annotations.consecutiveZeroRuns).toBe(3);
  });

  it("does not warn for quiet or healthy-output sources", async () => {
    const quietLogs = captureLogs();
    const quiet = makeClient({
      recentRuns: [
        runDoc({ daysAgo: 1, rowsWritten: 0, source: "tcgdex" }),
        runDoc({ daysAgo: 2, rowsWritten: 0, source: "tcgdex" }),
        runDoc({ daysAgo: 3, rowsWritten: 0, source: "tcgdex" }),
      ],
    });
    await Effect.runPromise(
      reportZeroOutputForSource(quiet.client, "tcgdex", NOW).pipe(
        Effect.provide(Logger.replace(Logger.defaultLogger, quietLogs.logger)),
        Logger.withMinimumLogLevel(LogLevel.Debug),
      ),
    );
    expect(quietLogs.entries.find((e) => e.message === "Source completed with zero output")).toBeUndefined();

    const healthyLogs = captureLogs();
    const healthy = makeClient({
      recentRuns: [runDoc({ daysAgo: 1, rowsWritten: 2, source: "pokebeach-articles" })],
    });
    await Effect.runPromise(
      reportZeroOutputForSource(healthy.client, "pokebeach-articles", NOW).pipe(
        Effect.provide(Logger.replace(Logger.defaultLogger, healthyLogs.logger)),
        Logger.withMinimumLogLevel(LogLevel.Debug),
      ),
    );
    expect(healthyLogs.entries.find((e) => e.message === "Source completed with zero output")).toBeUndefined();
  });

  it("logs a skipped warning and succeeds when the recent-run read fails", async () => {
    const logs = captureLogs();
    const { client } = makeClient({ failQuery: true });

    await Effect.runPromise(
      reportZeroOutputForSource(client, "pokebeach-articles", NOW).pipe(
        Effect.provide(Logger.replace(Logger.defaultLogger, logs.logger)),
        Logger.withMinimumLogLevel(LogLevel.Debug),
      ),
    );

    expect(logs.entries.find((e) => e.message === "Zero-output check skipped")).toBeDefined();
  });
});

describe("RunCompletion zero-output reporting", () => {
  it("logs the warning from markRunComplete for the completed run's source", async () => {
    const logs = captureLogs();
    const { captured, client } = makeClient({
      recentRuns: [
        runDoc({ daysAgo: 1, itemsProcessed: 5, rowsWritten: 0, source: "pokebeach-articles" }),
        runDoc({ daysAgo: 2, itemsProcessed: 5, rowsWritten: 0, source: "pokebeach-articles" }),
        runDoc({ daysAgo: 3, itemsProcessed: 5, rowsWritten: 0, source: "pokebeach-articles" }),
      ],
    });

    await Effect.runPromise(
      Effect.flatMap(RunCompletion, (rc) => rc.markRunComplete("run-1")).pipe(
        Effect.provide(RunCompletionLive(client)),
        Effect.provide(Logger.replace(Logger.defaultLogger, logs.logger)),
        Logger.withMinimumLogLevel(LogLevel.Debug),
      ),
    );

    expect(captured.update?.status).toBe("completed");
    expect(logs.entries.find((e) => e.message === "Source completed with zero output")).toBeDefined();
  });
});
