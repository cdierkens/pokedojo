import { Effect, Layer } from "effect";
import { describe, expect, it, vi } from "vitest";

import { RunCompletion } from "./run-completion.js";
import { StaleUnitSweeper, StaleUnitSweeperLive } from "./stale-unit-sweeper.js";

// ─── Fake Firestore ─────────────────────────────────────────────────────────

interface FakeRun {
  data: Record<string, unknown>;
  readonly id: string;
  units: FakeUnit[];
}

interface FakeUnit {
  readonly data: Record<string, unknown>;
  readonly id: string;
  ref: unknown;
}

// RunCompletion tag must be provided. Build a fake that records completion.
function buildSweeper(client: ReturnType<typeof makeFakeClient>["client"]) {
  const markRunCompleteCalls: string[] = [];
  const RunCompletionTest = Layer.succeed(RunCompletion, {
    completeRun: () => Effect.void,
    markRunComplete: (runId: string) => {
      markRunCompleteCalls.push(runId);
      return Effect.void;
    },
  });
  const sweeperLayer = StaleUnitSweeperLive(client).pipe(Layer.provide(RunCompletionTest));
  return { markRunCompleteCalls, sweeperLayer };
}

function makeFakeClient(runs: FakeRun[]) {
  const committedBatches: { ref: unknown; update: Record<string, unknown> }[][] = [];
  const completedRunIds: string[] = [];

  // Query builder — supports a single where() with a simple match, plus
  // chained where() (Firestore allows multiple). Filters accumulate.
  const makeQuery = (kind: "runs" | "units", runId?: string) => {
    const filters: { field: string; value: unknown; }[] = [];
    const build = () => {
      const query = {
        async get() {
          if (kind === "runs") {
            const docs = runs
              .filter((r) => filters.every((f) => {
                const values = Array.isArray(f.value) ? f.value : [f.value];
                return values.includes(r.data[f.field]);
              }))
              .map((r) => ({ data: () => r.data, id: r.id }));
            return { docs, empty: docs.length === 0 };
          }
          const run = runs.find((r) => r.id === runId);
          const docs = (run?.units ?? [])
            .filter((u) => filters.every((f) => {
              const values = Array.isArray(f.value) ? f.value : [f.value];
              return values.includes(u.data[f.field]);
            }))
            .map((u) => ({ data: () => u.data, id: u.id, ref: u.ref }));
          return { docs, empty: docs.length === 0 };
        },
        where(field: string, _op: string, value: unknown) {
          filters.push({ field, value });
          return build();
        },
      };
      return query;
    };
    return build();
  };

  const client = {
    db: {
      batch() {
        const items: { ref: unknown; update: Record<string, unknown> }[] = [];
        return {
          commit: vi.fn(async () => {
            committedBatches.push(items);
          }),
          update: (ref: unknown, update: Record<string, unknown>) => {
            items.push({ ref, update });
          },
        };
      },
      collection(path: string) {
        if (path === "ingest_runs") {
          return {
            doc: (id: string) => ({
              collection: () => makeQuery("units", id),
              id,
            }),
            where: () => makeQuery("runs"),
          };
        }
        return { doc: () => ({ collection: () => makeQuery("units", ""), id: "" }), where: () => makeQuery("runs") };
      },
      runTransaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => {
        const tx = {
          async get(ref: { id: string }) {
            const run = runs.find((r) => r.id === ref.id);
            return { data: () => run?.data ?? {} };
          },
          update(ref: { id: string }, update: Record<string, unknown>) {
            const run = runs.find((r) => r.id === ref.id);
            if (run) {
              run.data = { ...run.data, ...update };
              if (update.status === "completed" || update.status === "completed_with_errors") {
                completedRunIds.push(run.id);
              }
            }
          },
        };
        return fn(tx);
      }),
    },
  };

  return { client, committedBatches, completedRunIds };
}

function makeUnit(id: string, status: string, updatedAtMinutesAgo: number): FakeUnit {
  return {
    data: {
      status,
      updatedAt: new Date(Date.now() - updatedAtMinutesAgo * 60 * 1000),
    },
    id,
    ref: `unit-ref-${id}`,
  };
}

// ─── Tests ──────────────────────────────────────────────────────────────────

describe("StaleUnitSweeper — max run duration", () => {
  it("force-completes a run older than the max duration, sweeping pending + processing units", async () => {
    const run = {
      data: {
        itemsFailed: 0,
        itemsProcessed: 0,
        source: "limitless-play-decklists",
        startedAt: new Date(Date.now() - 7 * 60 * 60 * 1000),
        status: "dispatched",
        totalDispatched: 3,
      },
      id: "run-old",
      units: [
        makeUnit("a", "pending", 100),
        makeUnit("b", "processing", 5), // recent — would NOT be swept by stale logic
        makeUnit("c", "succeeded", 100),
      ],
    };
    const { client, committedBatches } = makeFakeClient([run]);
    const { markRunCompleteCalls, sweeperLayer } = buildSweeper(client);

    const result = await Effect.runPromise(
      Effect.flatMap(StaleUnitSweeper, (s) => s.sweep()).pipe(Effect.provide(sweeperLayer))
    );

    // Both pending + processing swept to failed
    const batchUpdates = committedBatches.flat().map((b) => b.update);
    expect(batchUpdates).toHaveLength(2);
    expect(batchUpdates.every((u) => u.status === "failed")).toBe(true);
    expect(batchUpdates.every((u) => String(u.error).includes("max duration"))).toBe(true);
    // Run completed via markRunComplete
    expect(markRunCompleteCalls).toContain("run-old");
    // Result reports the run as completed with 2 swept
    const runResult = result.runs.find((r) => r.runId === "run-old");
    expect(runResult?.completed).toBe(true);
    expect(runResult?.staleUnitsSwept).toBe(2);
  });

  it("does not touch a recently-active run under the max duration", async () => {
    const run = {
      data: {
        itemsFailed: 0,
        itemsProcessed: 1,
        source: "limitless-play-decklists",
        startedAt: new Date(Date.now() - 1 * 60 * 60 * 1000),
        status: "dispatched",
        totalDispatched: 2,
      },
      id: "run-fresh",
      units: [
        makeUnit("a", "processing", 1), // recent activity
        makeUnit("b", "succeeded", 100),
      ],
    };
    const { client, committedBatches } = makeFakeClient([run]);
    const { markRunCompleteCalls, sweeperLayer } = buildSweeper(client);

    const result = await Effect.runPromise(
      Effect.flatMap(StaleUnitSweeper, (s) => s.sweep()).pipe(Effect.provide(sweeperLayer))
    );

    expect(committedBatches.flat()).toHaveLength(0);
    expect(markRunCompleteCalls).not.toContain("run-fresh");
    expect(result.totalSwept).toBe(0);
  });

  it("sweeps only genuinely stale processing units for an under-cap inactive run", async () => {
    const run = {
      data: {
        itemsFailed: 0,
        itemsProcessed: 0,
        source: "tcgdex",
        startedAt: new Date(Date.now() - 1 * 60 * 60 * 1000),
        status: "running",
        totalDispatched: 3,
      },
      id: "run-stale",
      units: [
        makeUnit("a", "processing", 30), // stale (>15 min)
        makeUnit("b", "processing", 1), // recent — not swept
        makeUnit("c", "succeeded", 100),
      ],
    };
    const { client, committedBatches } = makeFakeClient([run]);
    const { markRunCompleteCalls, sweeperLayer } = buildSweeper(client);

    const result = await Effect.runPromise(
      Effect.flatMap(StaleUnitSweeper, (s) => s.sweep()).pipe(Effect.provide(sweeperLayer))
    );

    // Only the genuinely stale unit is swept
    const batchUpdates = committedBatches.flat().map((b) => b.update);
    expect(batchUpdates).toHaveLength(1);
    expect(batchUpdates[0].error).toContain("Cloud Tasks retries exhausted");
    // After sweeping 1 of 3, not complete
    expect(markRunCompleteCalls).not.toContain("run-stale");
    expect(result.totalSwept).toBe(1);
  });
});