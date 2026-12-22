import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import type { IngestFirestoreClient } from "./run-tracker-shared.js";

import { RunStore, RunStoreLive } from "./run-store.js";

interface FakeRunDoc {
  readonly data: Record<string, unknown>;
  readonly id: string;
}

interface QueryCall {
  readonly filters: { field: string; op: string; value: unknown }[];
  limit?: number;
  orderBy?: { direction: string; field: string };
  readonly startAfterCursors: unknown[];
}

function makeClient(pages: readonly (readonly FakeRunDoc[])[]) {
  let pageIndex = 0;
  const queries: QueryCall[] = [];
  const makeQuery = () => {
    const call: QueryCall = { filters: [], startAfterCursors: [] };
    queries.push(call);
    const query = {
      get: async () => ({
        docs: (pages[pageIndex] ?? []).map((doc) => ({
          data: () => doc.data,
          id: doc.id,
        })),
      }),
      limit: (value: number) => {
        call.limit = value;
        return query;
      },
      orderBy: (field: string, direction: string) => {
        call.orderBy = { direction, field };
        return query;
      },
      startAfter: (cursor: unknown) => {
        call.startAfterCursors.push(cursor);
        pageIndex += 1;
        return query;
      },
      where: (field: string, op: string, value: unknown) => {
        call.filters.push({ field, op, value });
        return query;
      },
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
  return { client, queries };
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
    const { client, queries } = makeClient([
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
    expect(queries).toHaveLength(1);
    expect(queries[0]).toEqual({
      filters: [
        { field: "source", op: "==", value: "test-source" },
        {
          field: "status",
          op: "in",
          value: ["completed", "completed_with_errors"],
        },
      ],
      limit: 20,
      orderBy: { direction: "desc", field: "startedAt" },
      startAfterCursors: [],
    });
  });

  it("marks the current run and pages past watermarkless completed runs", async () => {
    const firstPage = Array.from({ length: 20 }, (_, i) => runDoc(`swept-${String(i)}`));
    const { client, queries } = makeClient([
      firstPage,
      [runDoc("watermarked-run", { processedIds: ["a"], syncedAt: "2026-01-01" })],
    ]);

    const result = await Effect.runPromise(
      Effect.gen(function* () {
        const store = yield* RunStore;
        return yield* store.getLastCompletedRunWithWatermark("test-source", "current-run");
      }).pipe(Effect.provide(RunStoreLive(client))),
    );

    expect(result?.id).toBe("watermarked-run");
    expect(queries).toHaveLength(2);
    expect(queries[1]?.startAfterCursors).toHaveLength(1);
    expect(queries[1]?.startAfterCursors[0]).toMatchObject({ id: "swept-19" });
  });

  it("skips the current run when it is already completed", async () => {
    const { client } = makeClient([
      [
        runDoc("current-run", { processedIds: ["current"], syncedAt: "2026-01-02" }),
        runDoc("earlier-run", { processedIds: ["earlier"], syncedAt: "2026-01-01" }),
      ],
    ]);

    const result = await Effect.runPromise(
      Effect.gen(function* () {
        const store = yield* RunStore;
        return yield* store.getLastCompletedRunWithWatermark("test-source", "current-run");
      }).pipe(Effect.provide(RunStoreLive(client))),
    );

    expect(result?.id).toBe("earlier-run");
  });

  it("returns null when no completed run has a watermark", async () => {
    const { client } = makeClient([[runDoc("swept-run")]]);

    const result = await Effect.runPromise(
      Effect.gen(function* () {
        const store = yield* RunStore;
        return yield* store.getLastCompletedRunWithWatermark("test-source");
      }).pipe(Effect.provide(RunStoreLive(client))),
    );

    expect(result).toBeNull();
  });
});
