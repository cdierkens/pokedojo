import { Effect } from "effect";
import { describe, expect, it, vi } from "vitest";

import type { IngestFirestoreClient } from "./run-tracker-shared.js";

import { RunCompletion, RunCompletionLive } from "./run-completion.js";

// Minimal Firestore transaction mock — records the update payload so we can
// assert on the watermark-vs-metadata promotion logic.
interface FakeTx {
  get: (ref: unknown) => Promise<{ data: () => Record<string, unknown> }>;
  update: (ref: unknown, update: Record<string, unknown>) => void;
}

function makeFakeClient(runData: Record<string, unknown>) {
  const captured: { update: null | Record<string, unknown> } = { update: null };
  const runRef = Symbol("runRef");

  const tx: FakeTx = {
    get: vi.fn(async (_ref: unknown) => ({ data: () => runData })),
    update: vi.fn((_ref: unknown, update: Record<string, unknown>) => {
      captured.update = update;
    }),
  };

  const client: IngestFirestoreClient = {
    db: {
      batch: () => ({}),
      collection: () => ({
        doc: () => runRef,
      }),
      runTransaction: vi.fn(async (fn: (tx: FakeTx) => Promise<void>) => {
        await fn(tx);
      }),
    },
  };

  return { captured, client, tx };
}

describe("RunCompletion.markRunComplete — watermark fallback", () => {
  it("uses provided watermark verbatim", async () => {
    const { captured, client } = makeFakeClient({
      itemsFailed: 0,
      metadata: { cardCounts: { setA: 10 } },
      status: "dispatched",
    });
    const layer = RunCompletionLive(client);

    await Effect.runPromise(
      Effect.flatMap(RunCompletion, (rc) =>
        rc.markRunComplete("run-1", { setsEtag: "explicit" })
      ).pipe(Effect.provide(layer))
    );

    expect(captured.update?.watermark).toEqual({ setsEtag: "explicit" });
    expect(captured.update?.status).toBe("completed");
  });

  it("promotes discovery metadata → watermark when no watermark is provided", async () => {
    const meta = { cardCounts: { setA: 10 }, setMappings: { setA: "LIVE-A" }, setsEtag: "abc" };
    const { captured, client } = makeFakeClient({
      itemsFailed: 173,
      metadata: meta,
      status: "dispatched",
    });
    const layer = RunCompletionLive(client);

    await Effect.runPromise(
      Effect.flatMap(RunCompletion, (rc) => rc.markRunComplete("run-2")).pipe(
        Effect.provide(layer)
      )
    );

    expect(captured.update?.watermark).toEqual(meta);
    expect(captured.update?.status).toBe("completed_with_errors");
  });

  it("excludes array-valued metadata fields from the promoted watermark", async () => {
    const meta = { discoveredIds: Array.from({ length: 10684 }, (_, i) => `id-${i}`), setsEtag: "abc" };
    const { captured, client } = makeFakeClient({
      itemsFailed: 0,
      metadata: meta,
      status: "dispatched",
    });
    const layer = RunCompletionLive(client);

    await Effect.runPromise(
      Effect.flatMap(RunCompletion, (rc) => rc.markRunComplete("run-2b")).pipe(
        Effect.provide(layer)
      )
    );

    expect(captured.update?.watermark).toEqual({ setsEtag: "abc" });
    expect(captured.update?.watermark).not.toHaveProperty("discoveredIds");
    expect(captured.update?.status).toBe("completed");
  });

  it("does not set a watermark when metadata contains only array fields", async () => {
    const meta = { discoveredIds: ["a", "b", "c"] };
    const { captured, client } = makeFakeClient({
      itemsFailed: 0,
      metadata: meta,
      status: "dispatched",
    });
    const layer = RunCompletionLive(client);

    await Effect.runPromise(
      Effect.flatMap(RunCompletion, (rc) => rc.markRunComplete("run-2c")).pipe(
        Effect.provide(layer)
      )
    );

    expect(captured.update?.watermark).toBeUndefined();
    expect(captured.update?.status).toBe("completed");
  });

  it("does not set watermark when neither watermark nor metadata is available", async () => {
    const { captured, client } = makeFakeClient({
      itemsFailed: 0,
      status: "dispatched",
    });
    const layer = RunCompletionLive(client);

    await Effect.runPromise(
      Effect.flatMap(RunCompletion, (rc) => rc.markRunComplete("run-3")).pipe(
        Effect.provide(layer)
      )
    );

    expect(captured.update?.watermark).toBeUndefined();
    expect(captured.update?.status).toBe("completed");
  });

  it("skips update when status is not completable", async () => {
    const { captured, client } = makeFakeClient({
      itemsFailed: 0,
      metadata: { cardCounts: {} },
      status: "completed",
    });
    const layer = RunCompletionLive(client);

    await Effect.runPromise(
      Effect.flatMap(RunCompletion, (rc) => rc.markRunComplete("run-4")).pipe(
        Effect.provide(layer)
      )
    );

    expect(captured.update).toBeNull();
  });
});

describe("RunCompletion.completeRun", () => {
  it("persists run stats including rowsWritten", async () => {
    const captured: { update: null | Record<string, unknown> } = { update: null };
    const client: IngestFirestoreClient = {
      db: {
        batch: () => ({}),
        collection: () => ({
          doc: () => ({
            get: async () => ({ data: () => ({}) }),
            update: async (update: Record<string, unknown>) => {
              captured.update = update;
            },
          }),
        }),
        runTransaction: () => Promise.reject(new Error("unused")),
      },
    };

    await Effect.runPromise(
      Effect.flatMap(RunCompletion, (rc) =>
        rc.completeRun("run-c", {
          errors: ["one error"],
          itemsFailed: 2,
          itemsProcessed: 5,
          rowsWritten: 7,
        }),
      ).pipe(Effect.provide(RunCompletionLive(client))),
    );

    expect(captured.update).toMatchObject({
      errors: ["one error"],
      itemsFailed: 2,
      itemsProcessed: 5,
      rowsWritten: 7,
      status: "completed",
    });
  });
});
