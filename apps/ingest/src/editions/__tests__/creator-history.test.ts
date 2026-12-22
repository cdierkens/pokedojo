import type { Firestore } from "@google-cloud/firestore";

import { Effect, Layer } from "effect";
import { describe, expect, it } from "vitest";

import {
  type CreatorAppearance,
  CreatorHistory,
  type CreatorHistoryDb,
  type CreatorHistoryDocSnapshot,
  CreatorHistoryLive,
  type CreatorHistoryQuerySnapshot,
  makeCreatorHistoryService,
} from "../creator-history.js";
import { FirestoreClient } from "../store.js";

function makeDb(initialRows: readonly CreatorAppearance[] = []): {
  readonly added: unknown[];
  readonly db: CreatorHistoryDb;
  readonly docs: Map<string, Record<string, unknown>>;
} {
  const added: unknown[] = [];
  const docs = new Map<string, Record<string, unknown>>();

  const db: CreatorHistoryDb = {
    collection: () => ({
      doc: (id) => ({
        create: async (row) => {
          if (docs.has(id)) return Promise.reject({ code: 6 });
          docs.set(id, row);
          added.push(row);
        },
      }),
      where: (_fieldPath, _opStr, value) => ({
        get: async () =>
          makeSnapshot(
            initialRows.filter(
              (row) => row.featuredAt >= String(value),
            ),
          ),
        orderBy: () => ({
          get: async () =>
            makeSnapshot(
              initialRows.filter(
                (row) => row.featuredAt >= String(value),
              ),
            ),
        }),
      }),
    }),
  };

  return { added, db, docs };
}

function makeSnapshot(rows: readonly unknown[]): CreatorHistoryQuerySnapshot {
  return {
    docs: rows.map(
      (row): CreatorHistoryDocSnapshot => ({
        data: () => row,
      }),
    ),
  };
}

describe("CreatorHistory service", () => {
  it("getRecentAppearances returns only rows inside the lookback window", async () => {
    const { db } = makeDb([
      {
        creatorId: "TrickyGym (YouTube)",
        editionId: "2026-05-26",
        featuredAt: "2026-05-26T10:00:00.000Z",
        storyCount: 2,
      },
      {
        creatorId: "Celio's Network (YouTube)",
        editionId: "2026-03-01",
        featuredAt: "2026-03-01T10:00:00.000Z",
        storyCount: 1,
      },
    ]);

    const service = makeCreatorHistoryService(
      db,
      () => new Date("2026-06-02T12:00:00.000Z"),
    );

    const result = await Effect.runPromise(service.getRecentAppearances(4));

    // Only the May entry should pass the 4-week lookback filter
    expect(result).toEqual([
      {
        creatorId: "TrickyGym (YouTube)",
        editionId: "2026-05-26",
        featuredAt: "2026-05-26T10:00:00.000Z",
        storyCount: 2,
      },
    ]);
  });

  it("recordAppearances writes one document per creator", async () => {
    const { added, db } = makeDb();
    const service = makeCreatorHistoryService(
      db,
      () => new Date("2026-06-02T12:00:00.000Z"),
    );

    await Effect.runPromise(
      service.recordAppearances("2026-06-02", [
        { creatorId: "TrickyGym (YouTube)", storyCount: 2 },
        { creatorId: "PokéBeach", storyCount: 1 },
      ]),
    );

    expect(added).toHaveLength(2);

    expect(added[0]).toEqual({
      creatorId: "TrickyGym (YouTube)",
      editionId: "2026-06-02",
      featuredAt: "2026-06-02T12:00:00.000Z",
      storyCount: 2,
    });

    expect(added[1]).toEqual({
      creatorId: "PokéBeach",
      editionId: "2026-06-02",
      featuredAt: "2026-06-02T12:00:00.000Z",
      storyCount: 1,
    });
  });

  it("keeps the first creator appearance document when an edition is replayed", async () => {
    const { db, docs } = makeDb();
    let now = new Date("2026-06-02T12:00:00.000Z");
    const service = makeCreatorHistoryService(db, () => now);

    await Effect.runPromise(
      service.recordAppearances("2026-06-02", [
        { creatorId: "TrickyGym (YouTube)", storyCount: 2 },
        { creatorId: "r/pkmntcg", storyCount: 1 },
      ]),
    );

    now = new Date("2026-06-03T12:00:00.000Z");
    await Effect.runPromise(
      service.recordAppearances("2026-06-02", [
        { creatorId: "TrickyGym (YouTube)", storyCount: 9 },
        { creatorId: "r/pkmntcg", storyCount: 7 },
      ]),
    );

    expect(docs.size).toBe(2);
    expect(Array.from(docs.keys()).some((id) => id.includes("/"))).toBe(false);
    expect(docs.get("2026-06-02__TrickyGym%20(YouTube)")).toEqual({
      creatorId: "TrickyGym (YouTube)",
      editionId: "2026-06-02",
      featuredAt: "2026-06-02T12:00:00.000Z",
      storyCount: 2,
    });
    expect(docs.get("2026-06-02__r%2Fpkmntcg")).toEqual({
      creatorId: "r/pkmntcg",
      editionId: "2026-06-02",
      featuredAt: "2026-06-02T12:00:00.000Z",
      storyCount: 1,
    });
  });

  it("CreatorHistoryLive writes deterministic create-if-absent documents", async () => {
    const docs = new Map<string, Record<string, unknown>>();
    const mockDb = {
      collection: () => ({
        doc: (id: string) => ({
          create: async (row: Record<string, unknown>) => {
            if (docs.has(id)) return Promise.reject({ code: 6 });
            docs.set(id, row);
          },
        }),
        where: () => ({
          orderBy: () => ({ get: async () => ({ docs: [] }) }),
        }),
      }),
    };
    const layer = CreatorHistoryLive.pipe(
      // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- Minimal Firestore mock for unit tests
      Layer.provide(Layer.succeed(FirestoreClient, { instance: mockDb as unknown as Firestore })),
    );

    await Effect.runPromise(
      Effect.gen(function* () {
        const service = yield* CreatorHistory;
        yield* service.recordAppearances("2026-06-02", [{ creatorId: "r/pkmntcg", storyCount: 1 }]);
        yield* service.recordAppearances("2026-06-02", [{ creatorId: "r/pkmntcg", storyCount: 5 }]);
      }).pipe(Effect.provide(layer)),
    );

    expect(docs.size).toBe(1);
    expect(docs.get("2026-06-02__r%2Fpkmntcg")?.storyCount).toBe(1);
  });
});
