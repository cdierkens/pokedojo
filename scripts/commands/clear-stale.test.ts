import type { IngestRun, TrackerError } from "@pokedojo/ingest-framework";

import { RunStore, RunTrackerError } from "@pokedojo/ingest-framework";
import { Effect, Logger } from "effect";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  clearStaleCommand,
  clearStaleRuns,
  DEFAULT_TTL_MINUTES,
  handleClearStaleError,
} from "./clear-stale.js";
import { parseCommandArgs } from "./test-cli.js";

const makeRun = (overrides: Partial<IngestRun> = {}): IngestRun => ({
  completedAt: null,
  errors: [],
  id: "run-1",
  itemsFailed: 0,
  itemsProcessed: 0,
  source: "tcgdex",
  startedAt: new Date("2026-12-21T10:00:00.000Z"),
  status: "running",
  ...overrides,
});

const makeRunStore = (options: {
  failRunFailure?: { readonly error: TrackerError; readonly runId: string };
  findStaleResult?: Effect.Effect<readonly IngestRun[], TrackerError>;
} = {}) => {
  const failed: { errors: readonly string[]; runId: string }[] = [];
  const ttlCalls: number[] = [];
  const base = RunStore.of({
    createCompletedRun: () => Effect.die("unexpected"),
    failRun: (runId, errors) => {
      failed.push({ errors, runId });
      return options.failRunFailure?.runId === runId
        ? Effect.fail(options.failRunFailure.error)
        : Effect.void;
    },
    findStaleRuns: (ttlMs) => {
      ttlCalls.push(ttlMs);
      return options.findStaleResult ?? Effect.succeed([]);
    },
    getLastCompletedRun: () => Effect.succeed(null),
    getLastRun: () => Effect.succeed(null),
    getLatestRun: () => Effect.succeed(null),
    getRun: () => Effect.succeed(null),
    listSucceededUnitIds: () => Effect.succeed([]),
    markRunDispatched: () => Effect.void,
    setRunMetadata: () => Effect.void,
    setTotalDispatched: () => Effect.void,
    startRun: () => Effect.die("unexpected"),
    startRunWithParams: () => Effect.die("unexpected"),
  });
  return { failed, service: base, ttlCalls };
};

const captureLogs = () => {
  const logs: string[] = [];
  const logger = Logger.replace(
    Logger.defaultLogger,
    Logger.make(({ message }) => {
      logs.push(Array.isArray(message) ? message.map(String).join(" ") : String(message));
    }),
  );
  return { logger, logs };
};

const ORIGINAL_EXIT_CODE = process.exitCode;

afterEach(() => {
  process.exitCode = ORIGINAL_EXIT_CODE;
  vi.restoreAllMocks();
});

describe("ops clear-stale", () => {
  it("parses defaults and explicit flags", async () => {
    const defaults = await parseCommandArgs(clearStaleCommand, []);
    expect(defaults).toEqual({ dryRun: false, ttl: DEFAULT_TTL_MINUTES });

    const explicit = await parseCommandArgs(clearStaleCommand, ["--ttl", "30", "--dry-run"]);
    expect(explicit).toEqual({ dryRun: true, ttl: 30 });
  });

  it("dry-run reports stale runs with the ttl in milliseconds without failing them", async () => {
    const stale = makeRun({ id: "run-stale", status: "dispatched" });
    const store = makeRunStore({ findStaleResult: Effect.succeed([stale]) });
    const { logger, logs } = captureLogs();

    await Effect.runPromise(
      clearStaleRuns({ dryRun: true, ttl: 30 }).pipe(
        Effect.provideService(RunStore, store.service),
        Effect.provide(logger),
      ),
    );

    expect(store.ttlCalls).toEqual([30 * 60 * 1000]);
    expect(store.failed).toEqual([]);
    expect(logs.join("\n")).toContain("run-stale");
    expect(logs.join("\n")).toContain("--dry-run: no changes made.");
  });

  it("apply fails each stale run with its TTL message", async () => {
    const stale = [
      makeRun({ id: "run-a", status: "running" }),
      makeRun({ id: "run-b", status: "dispatched" }),
    ];
    const store = makeRunStore({ findStaleResult: Effect.succeed(stale) });
    const { logger } = captureLogs();

    await Effect.runPromise(
      clearStaleRuns({ dryRun: false, ttl: 10 }).pipe(
        Effect.provideService(RunStore, store.service),
        Effect.provide(logger),
      ),
    );

    expect(store.ttlCalls).toEqual([10 * 60 * 1000]);
    expect(store.failed).toEqual([
      { errors: ["Run expired: no activity for 10 minutes"], runId: "run-a" },
      { errors: ["Run expired: no activity for 10 minutes"], runId: "run-b" },
    ]);
  });

  it("does nothing when there are no stale runs", async () => {
    const store = makeRunStore();
    const { logger, logs } = captureLogs();

    await Effect.runPromise(
      clearStaleRuns({ dryRun: false, ttl: 10 }).pipe(
        Effect.provideService(RunStore, store.service),
        Effect.provide(logger),
      ),
    );

    expect(store.failed).toEqual([]);
    expect(logs.join("\n")).toContain("No stale runs found.");
  });

  it("does not write anything when finding stale runs fails", async () => {
    const store = makeRunStore({
      findStaleResult: Effect.fail(
        new RunTrackerError({ message: "firestore down", operation: "findStaleRuns" }),
      ),
    });
    const exit = await Effect.runPromiseExit(
      clearStaleRuns({ dryRun: false, ttl: 10 }).pipe(
        Effect.provideService(RunStore, store.service),
      ),
    );

    expect(exit._tag).toBe("Failure");
    expect(store.failed).toEqual([]);
  });

  it("stops applying after a failRun error instead of writing later runs", async () => {
    const stale = [makeRun({ id: "run-a" }), makeRun({ id: "run-b" })];
    const store = makeRunStore({
      failRunFailure: {
        error: new RunTrackerError({ message: "write failed", operation: "failRun(run-a)" }),
        runId: "run-a",
      },
      findStaleResult: Effect.succeed(stale),
    });
    const { logger } = captureLogs();
    const exit = await Effect.runPromiseExit(
      clearStaleRuns({ dryRun: false, ttl: 10 }).pipe(
        Effect.provideService(RunStore, store.service),
        Effect.provide(logger),
      ),
    );

    expect(exit._tag).toBe("Failure");
    expect(store.failed.map((entry) => entry.runId)).toEqual(["run-a"]);
  });

  it("command error handler reports the error and sets a failing exit code", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    process.exitCode = undefined;
    await Effect.runPromise(
      handleClearStaleError(
        new RunTrackerError({ message: "firestore down", operation: "findStaleRuns" }),
      ),
    );
    expect(errorSpy).toHaveBeenCalledWith(
      "Failed to clear stale runs:",
      expect.stringContaining("firestore down"),
    );
    expect(process.exitCode).toBe(1);
  });
});
