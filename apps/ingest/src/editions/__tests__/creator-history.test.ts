import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import {
  type CreatorAppearance,
  type CreatorHistoryDb,
  type CreatorHistoryDocSnapshot,
  type CreatorHistoryQuerySnapshot,
  makeCreatorHistoryService,
} from "../creator-history.js";

function makeDb(initialRows: readonly CreatorAppearance[] = []): {
  readonly added: unknown[];
  readonly db: CreatorHistoryDb;
} {
  const added: unknown[] = [];

  const db: CreatorHistoryDb = {
    collection: () => ({
      add: async (row) => {
        added.push(row);
        return { id: `appearance-${String(added.length)}` };
      },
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

  return { added, db };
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
});
