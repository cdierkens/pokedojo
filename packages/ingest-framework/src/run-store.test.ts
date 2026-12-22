import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import type { IngestFirestoreClient } from "./run-tracker-shared.js";

import { RunStore, RunStoreLive } from "./run-store.js";

interface FakeRunDoc {
  readonly data: Record<string, unknown>;
  readonly id: string;
}

function makeClient(pages: readonly (readonly FakeRunDoc[])[]) {
  let pageIndex = 0;
  const makeQuery = () => {
    const query = {
      get: async () => ({
        docs: (pages[pageIndex] ?? []).map((doc) => ({
          data: () => doc.data,
          id: doc.id,
        })),
      }),
      limit: () => query,
      orderBy: () => query,
      startAfter: () => {
        pageIndex += 1;
        return query;
      },
      where: () => query,
    };
    return query;
  };

  const client: IngestFirestoreClient = {
    db: {
      batch: () => ({}),
      collection: () => makeQuery(),
      runTransaction: async () => undefined,
    },
  };
  return client;
}

function runDoc(id: string, watermark?: Record<string, unknown>): FakeRunDoc {
  return {
    data: {
      completedAt: new Date("2026-01-02T00:00:00.000Z"),
      errors: [],
      id,
      itemsFailed: 0,
      itemsProcessed: 0,
      source: "test-source",
      startedAt: new Date("2026-01-02T00:00:00.000Z"),
      status: "completed",
      watermark,
    },
    id,
  };
}

describe("RunStore.getLastCompletedRunWithWatermark", () => {
  it("skips newer completed runs that have no watermark", async () => {
    const client = makeClient([
      [
        runDoc("swept-run"),
        runDoc("watermarked-run", { processedIds: ["a"], syncedAt: "2026-01-01" }),
      ],
    ]);

    const result = await Effect.runPromise(
      Effect.gen(function* () {
        const store = yield* RunStore;
        return yield* store.getLastCompletedRunWithWatermark("test-source");
      }).pipe(Effect.provide(RunStoreLive(client))),
    );

    expect(result?.id).toBe("watermarked-run");
  });

  it("pages past watermarkless completed runs to find an earlier watermark", async () => {
    const firstPage = Array.from({ length: 20 }, (_, i) => runDoc(`swept-${String(i)}`));
    const client = makeClient([
      firstPage,
      [runDoc("watermarked-run", { processedIds: ["a"], syncedAt: "2026-01-01" })],
    ]);

    const result = await Effect.runPromise(
      Effect.gen(function* () {
        const store = yield* RunStore;
        return yield* store.getLastCompletedRunWithWatermark("test-source");
      }).pipe(Effect.provide(RunStoreLive(client))),
    );

    expect(result?.id).toBe("watermarked-run");
  });

  it("returns null when no completed run has a watermark", async () => {
    const client = makeClient([[runDoc("swept-run")]]);

    const result = await Effect.runPromise(
      Effect.gen(function* () {
        const store = yield* RunStore;
        return yield* store.getLastCompletedRunWithWatermark("test-source");
      }).pipe(Effect.provide(RunStoreLive(client))),
    );

    expect(result).toBeNull();
  });
});
