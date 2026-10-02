import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import type { IngestRun, WorkUnit } from "./types.js";

import { createWatermarkedSource, dedupeUnits } from "./watermarked-source.js";

function discoverCtx(lastRun: IngestRun | null = null) {
  return { lastRun, params: undefined };
}

function discoveredIdsOf(source: { getDiscoveryMetadata?: () => Record<string, unknown> }) {
  return source.getDiscoveryMetadata?.().discoveredIds;
}

function sourceReturning(units: readonly WorkUnit[]) {
  return createWatermarkedSource({
    discoverItems: () => Effect.succeed(units),
    displayName: "Test",
    name: "test-source",
    work: () => Effect.succeed({ rowsWritten: 1 }),
  });
}

function unit(id: string): WorkUnit {
  return { id, metadata: {} };
}

describe("createWatermarkedSource discovery dedup", () => {
  it("collapses duplicate ids within a single discovery batch", async () => {
    // A listing page that renders the same tournament across several rows makes
    // discoverItems emit the same id many times. Each duplicate would otherwise
    // become its own work unit: its own fetch, its own BQ MERGE job (~20s each),
    // and its own duplicate row.
    const source = sourceReturning([unit("a"), unit("b"), unit("a"), unit("a"), unit("b")]);

    const discovered = await Effect.runPromise(source.discover(discoverCtx()));

    expect(discovered.map((u) => u.id)).toEqual(["a", "b"]);
  });

  it("keeps the first occurrence and preserves discovery order", async () => {
    const source = sourceReturning([unit("z"), unit("m"), unit("z"), unit("m"), unit("a")]);

    const discovered = await Effect.runPromise(source.discover(discoverCtx()));

    expect(discovered.map((u) => u.id)).toEqual(["z", "m", "a"]);
  });

  it("dedups before capturing discoveredIds metadata", async () => {
    const source = sourceReturning([unit("a"), unit("a"), unit("b")]);

    await Effect.runPromise(source.discover(discoverCtx()));

    expect(discoveredIdsOf(source)).toEqual(["a", "b"]);
  });

  it("still filters ids already present in the previous watermark", async () => {
    const source = sourceReturning([unit("old"), unit("new"), unit("new")]);

    const previousRun: IngestRun = {
      completedAt: new Date("2026-01-01T01:00:00.000Z"),
      errors: [],
      id: "prev-run",
      itemsFailed: 0,
      itemsProcessed: 1,
      source: "test-source",
      startedAt: new Date("2026-01-01T00:00:00.000Z"),
      status: "completed",
      watermark: { processedIds: ["old"], syncedAt: "2026-01-01T00:00:00.000Z" },
    };

    const discovered = await Effect.runPromise(source.discover(discoverCtx(previousRun)));

    expect(discovered.map((u) => u.id)).toEqual(["new"]);
  });

  it("collapses a 43x duplicate storm to a single unit", async () => {
    // The production failure: one tournament occupying 43 listing rows emitted
    // 43 identical units, producing 43 fetches and 43 duplicate BQ rows.
    const source = sourceReturning(Array.from({ length: 43 }, () => unit("28250")));

    const discovered = await Effect.runPromise(source.discover(discoverCtx()));

    expect(discovered).toHaveLength(1);
  });
});

describe("dedupeUnits", () => {
  it("collapses duplicate ids keeping the first occurrence", () => {
    const result = dedupeUnits([
      { id: "a", n: 1 },
      { id: "b", n: 1 },
      { id: "a", n: 2 },
    ]);
    expect(result).toEqual([{ id: "a", n: 1 }, { id: "b", n: 1 }]);
  });

  it("preserves discovery order", () => {
    const result = dedupeUnits([{ id: "z" }, { id: "m" }, { id: "z" }, { id: "a" }]);
    expect(result.map((u) => u.id)).toEqual(["z", "m", "a"]);
  });

  it("returns an empty array for empty input", () => {
    expect(dedupeUnits([])).toEqual([]);
  });

  it("collapses a card that appears in many sets", () => {
    // tcgdex pushes one unit per (set, card) pair, so a card in N sets is
    // pushed N times.
    const pushed = ["set:a", "set:b", "set:c"].flatMap((s) => [
      { id: s },
      { id: "shared" },
    ]);
    expect(dedupeUnits(pushed).map((u) => u.id)).toEqual(["set:a", "shared", "set:b", "set:c"]);
  });
});
