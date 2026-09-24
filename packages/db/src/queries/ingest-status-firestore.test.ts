/* eslint-disable @typescript-eslint/consistent-type-assertions -- Firestore SDK mock requires type assertion */
import { Timestamp } from "@google-cloud/firestore";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import { makeIngestStatusQueries } from "./ingest-status-firestore.js";

interface RunRow {
  readonly completedAt: Date | null;
  readonly id: string;
  readonly itemsFailed?: number;
  readonly itemsProcessed?: number;
  readonly source: string;
  readonly startedAt: Date;
  readonly status: string;
}

const rowToData = (r: RunRow): Record<string, unknown> => ({
  completedAt: r.completedAt === null ? null : Timestamp.fromDate(r.completedAt),
  errors: [],
  itemsFailed: r.itemsFailed ?? 0,
  itemsProcessed: r.itemsProcessed ?? 0,
  source: r.source,
  startedAt: Timestamp.fromDate(r.startedAt),
  status: r.status,
});

const toDoc = (r: RunRow) => ({ data: () => rowToData(r), id: r.id });

function buildMockDb(rows: RunRow[]) {
  type Predicate = (row: RunRow) => boolean;
  const eq = (field: "source" | "status", value: string): Predicate => (row) => row[field] === value;
  const inArr = (field: "source" | "status", values: readonly string[]): Predicate => (row) =>
    values.includes(row[field]);

  const chain = (predicates: Predicate[]) => ({
    get: async () => ({ docs: rows.filter((r) => predicates.every((p) => p(r))).map(toDoc) }),
    limit: (n: number) => ({
      get: async () => ({ docs: rows.filter((r) => predicates.every((p) => p(r))).slice(0, n).map(toDoc) }),
    }),
    orderBy: () => chain(predicates),
    where: (field: string, op: string, value: unknown) =>
      chain([...predicates, op === "in" ? inArr(field as "status", value as readonly string[]) : eq(field as "source" | "status", value as string)]),
  });

  return { collection: () => chain([]) } as unknown as FirebaseFirestore.Firestore;
}

const now = new Date();
const statusOf = (rows: RunRow[], source: string) => async () => {
  const statuses = await Effect.runPromise(makeIngestStatusQueries(buildMockDb(rows)).listSourceStatus());
  const match = statuses.find((s) => s.source === source);
  expect(match).toBeDefined();
  return match;
};

describe("IngestStatusQueries (Firestore)", () => {
  it("reports a recently completed run as healthy", async () => {
    const get = statusOf(
      [{ completedAt: new Date(now.getTime() - 60_000), id: "r1", source: "tcgdex", startedAt: new Date(now.getTime() - 300_000), status: "completed" }],
      "tcgdex",
    );
    const status = await get();
    expect(status?.health).toBe("healthy");
    expect(status?.lastRun?.status).toBe("completed");
    expect(status?.lastRun?.durationMs).toBeGreaterThan(0);
  });

  it("reports a failed run as failing", async () => {
    const get = statusOf(
      [{ completedAt: new Date(now.getTime() - 60_000), id: "r1", itemsFailed: 3, source: "limitless-meta", startedAt: new Date(now.getTime() - 300_000), status: "failed" }],
      "limitless-meta",
    );
    const status = await get();
    expect(status?.health).toBe("failing");
    expect(status?.lastRun?.itemsFailed).toBe(3);
  });

  it("reports a completed run older than 48h as stale", async () => {
    const get = statusOf(
      [{ completedAt: new Date(now.getTime() - 72 * 3_600_000), id: "r1", source: "pokemon-news", startedAt: new Date(now.getTime() - 72 * 3_600_000 - 60_000), status: "completed" }],
      "pokemon-news",
    );
    const status = await get();
    expect(status?.health).toBe("stale");
  });

  it("reports a source with no runs as stale", async () => {
    const get = statusOf([], "reddit-posts");
    const status = await get();
    expect(status?.health).toBe("stale");
    expect(status?.lastRun).toBeNull();
  });

  it("reports an in-progress run as running and surfaces the active run", async () => {
    const get = statusOf(
      [{ completedAt: null, id: "r2", itemsProcessed: 7, source: "youtube-vods", startedAt: new Date(now.getTime() - 60_000), status: "running" }],
      "youtube-vods",
    );
    const status = await get();
    expect(status?.health).toBe("running");
    expect(status?.activeRun?.status).toBe("running");
    expect(status?.activeRun?.itemsProcessed).toBe(7);
  });

  it("returns a status row for every tracked source", async () => {
    const statuses = await Effect.runPromise(makeIngestStatusQueries(buildMockDb([])).listSourceStatus());
    expect(statuses).toHaveLength(13);
    expect(statuses.every((s) => s.health === "stale")).toBe(true);
  });
});