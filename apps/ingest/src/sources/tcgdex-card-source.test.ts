import { Effect } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { BigQueryIngest } from "../bigquery/ingest.js";

import { makeTcgdexCardSource } from "./tcgdex-card-source.js";

// --- Mocks ---

const mockBqIngest = {
  mergeItems: vi.fn(() => Effect.succeed({ insertedCount: 0, mergedCount: 1, updatedCount: 1 })),
};

// Mock fetch globally
const mockFetch = vi.fn();

beforeEach(() => {
  mockFetch.mockReset();
  vi.stubGlobal("fetch", mockFetch);
});

afterEach(() => {
  vi.restoreAllMocks();
});

// --- Helpers ---

const LIVE_SET_ID = "sv08"; // Has abbreviation.official
const NON_LIVE_SET_ID = "base1"; // No abbreviation.official (old set)

/** A work unit is now a chunk of units, written in one batched MERGE. */
function chunkUnit(...units: readonly { readonly id: string; readonly metadata?: Record<string, unknown> }[]) {
  return { id: "batch-0", metadata: { batch: units } };
}

/** Create a set details response with card stubs and optional abbreviation */
function makeSetDetailsResponse(
  cards: { id: string; localId: string; name: string }[],
  abbreviation?: { official?: string }
) {
  return { abbreviation, cards };
}

/** Create a minimal sets list response */
function makeSetsResponse(sets: { cardCount: number; id: string; name: string; }[]) {
  return sets.map((s) => ({
    cardCount: { total: s.cardCount },
    id: s.id,
    name: s.name,
  }));
}

function runDiscover(source: ReturnType<typeof makeTcgdexCardSource>, ctx: Parameters<typeof source.discover>[0]) {
  return Effect.runPromise(source.discover(ctx));
}

/** Units now arrive in chunk units; flatten them back for assertions. */
function unitsOf(chunkUnits: readonly { readonly id: string; readonly metadata?: Record<string, unknown> }[]) {
  return chunkUnits.flatMap((u) => {
    const m = u.metadata;
    return Array.isArray(m?.batch) ? m.batch : [u];
  });
}

// --- Tests ---

describe("tcgdex-card-source discover", () => {
  // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- mock satisfies at call boundary
  const source = makeTcgdexCardSource({ bqIngest: mockBqIngest as never });

  describe("first run (no watermark)", () => {
    it("syncs sets that have abbreviation.official", async () => {
      const setsPayload = makeSetsResponse([
        { cardCount: 252, id: LIVE_SET_ID, name: "Surging Sparks" },
        { cardCount: 102, id: NON_LIVE_SET_ID, name: "Base Set" },
      ]);

      // /sets endpoint
      mockFetch.mockResolvedValueOnce({
        headers: new Headers({ etag: 'W/"abc123"' }),
        json: () => Promise.resolve(setsPayload),
        ok: true,
        status: 200,
      });

      // /sets/sv08 details — has Live code
      mockFetch.mockResolvedValueOnce({
        json: () =>
          Promise.resolve(
            makeSetDetailsResponse(
              [
                { id: "sv08-1", localId: "1", name: "Pikachu" },
                { id: "sv08-2", localId: "2", name: "Charizard" },
              ],
              { official: "SSP" }
            )
          ),
        ok: true,
        status: 200,
      });

      // /sets/base1 details — no Live code
      mockFetch.mockResolvedValueOnce({
        json: () =>
          Promise.resolve(
            makeSetDetailsResponse(
              [{ id: "base1-1", localId: "1", name: "Bulbasaur" }],
              undefined // no abbreviation
            )
          ),
        ok: true,
        status: 200,
      });

      const rawUnits = await runDiscover(source, {
        lastRun: null, // First run — no watermark
        params: {},
      });

      // Only sv08 cards + set (base1 skipped — no abbreviation)
      expect(unitsOf(rawUnits)).toHaveLength(3);
      expect(unitsOf(rawUnits)[0]).toMatchObject({ id: "set:sv08", metadata: { contentType: "set", liveCode: "SSP" } });
      expect(unitsOf(rawUnits)[1]).toMatchObject({ id: "sv08-1", metadata: { liveCode: "SSP", setId: LIVE_SET_ID } });
      expect(unitsOf(rawUnits)[2]).toMatchObject({ id: "sv08-2", metadata: { liveCode: "SSP", setId: LIVE_SET_ID } });

      // Fetched details for BOTH sets (to discover abbreviations)
      expect(mockFetch).toHaveBeenCalledTimes(3); // /sets + /sets/sv08 + /sets/base1
    });
  });

  describe("304 Not Modified (catalog unchanged)", () => {
    it("collapses a card that appears in many sets to a single work unit", async () => {
      // A card belongs to many sets, so discovery pushes the same card.id once
      // per set. Undeduped, one popular card became dozens of work units —
      // each its own fetch and its own ~20s BQ MERGE job, and its own duplicate
      // row. This is the same duplication multiplier as the tournament listing.
      const setsPayload = makeSetsResponse([
        { cardCount: 3, id: "s1", name: "Set One" },
        { cardCount: 3, id: "s2", name: "Set Two" },
      ]);

      mockFetch.mockResolvedValueOnce({
        headers: new Headers({ etag: 'W/"dup"' }),
        json: () => Promise.resolve(setsPayload),
        ok: true,
        status: 200,
      });
      // The same shared card id appears in both sets.
      mockFetch.mockResolvedValueOnce({
        json: () =>
          Promise.resolve(
            makeSetDetailsResponse(
              [
                { id: "shared-card", localId: "1", name: "Pikachu" },
                { id: "only-s1", localId: "2", name: "Bulbasaur" },
              ],
              { official: "S1" },
            ),
          ),
        ok: true,
        status: 200,
      });
      mockFetch.mockResolvedValueOnce({
        json: () =>
          Promise.resolve(
            makeSetDetailsResponse(
              [
                { id: "shared-card", localId: "1", name: "Pikachu" },
                { id: "only-s2", localId: "3", name: "Squirtle" },
              ],
              { official: "S2" },
            ),
          ),
        ok: true,
        status: 200,
      });

      // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- mock satisfies at call boundary
      const source = makeTcgdexCardSource({ bqIngest: mockBqIngest as never });

      const rawUnits = await Effect.runPromise(
        source.discover({ lastRun: null, params: {} }),
      );

      const ids = unitsOf(rawUnits).map((u) => u.id);
      // 2 set units + 3 distinct cards, not 2 sets + 4 pushes
      expect(ids).toHaveLength(new Set(ids).size);
      expect(ids.filter((i) => i === "shared-card")).toHaveLength(1);
      expect(ids).toContain("only-s1");
      expect(ids).toContain("only-s2");
    });

    it("returns empty array when ETag matches", async () => {
      mockFetch.mockResolvedValueOnce({
        headers: new Headers(),
        ok: false,
        status: 304,
      });

      const rawUnits = await runDiscover(source, {
        lastRun: {
          completedAt: new Date(),
          errors: [],
          id: "run-1",
          itemsFailed: 0,
          itemsProcessed: 100,
          source: "tcgdex",
          startedAt: new Date(),
          status: "completed",
          watermark: {
            cardCounts: { [LIVE_SET_ID]: 252 },
            setMappings: { [LIVE_SET_ID]: "SSP" },
            setsEtag: 'W/"abc123"',
            syncedAt: "2025-01-01T00:00:00Z",
          },
        },
        params: {},
      });

      expect(unitsOf(rawUnits)).toHaveLength(0);
      expect(mockFetch).toHaveBeenCalledTimes(1);
      // Verify If-None-Match header was sent
      expect(mockFetch).toHaveBeenCalledWith(
        expect.stringContaining("/sets"),
        expect.objectContaining({
          headers: expect.objectContaining({ "If-None-Match": 'W/"abc123"' }),
        })
      );
    });
  });

  describe("new set in catalog", () => {
    it("only fetches details for sets with changed card counts", async () => {
      const setsPayload = makeSetsResponse([
        { cardCount: 252, id: LIVE_SET_ID, name: "Surging Sparks" }, // unchanged
        { cardCount: 200, id: "me04", name: "Chaos Rising" }, // new set
      ]);

      // /sets endpoint — 200 (ETag changed)
      mockFetch.mockResolvedValueOnce({
        headers: new Headers({ etag: 'W/"newetag"' }),
        json: () => Promise.resolve(setsPayload),
        ok: true,
        status: 200,
      });

      // /sets/me04 details (only new set should be fetched)
      mockFetch.mockResolvedValueOnce({
        json: () =>
          Promise.resolve(
            makeSetDetailsResponse(
              [{ id: "me04-1", localId: "1", name: "Eevee" }],
              { official: "CRI" }
            )
          ),
        ok: true,
        status: 200,
      });

      const rawUnits = await runDiscover(source, {
        lastRun: {
          completedAt: new Date(),
          errors: [],
          id: "run-1",
          itemsFailed: 0,
          itemsProcessed: 252,
          source: "tcgdex",
          startedAt: new Date(),
          status: "completed",
          watermark: {
            cardCounts: { [LIVE_SET_ID]: 252 }, // sv08 unchanged at 252
            setMappings: { [LIVE_SET_ID]: "SSP" }, // known mapping
            setsEtag: 'W/"oldetag"',
            syncedAt: "2025-01-01T00:00:00Z",
          },
        },
        params: {},
      });

      // Only the new set's cards + set unit
      expect(unitsOf(rawUnits)).toHaveLength(2);
      expect(unitsOf(rawUnits)[0]).toMatchObject({ id: "set:me04", metadata: { contentType: "set", liveCode: "CRI" } });
      expect(unitsOf(rawUnits)[1]).toMatchObject({ id: "me04-1", metadata: { liveCode: "CRI", setId: "me04" } });

      // /sets + /sets/me04 (NOT /sets/sv08 since it's unchanged and already cached)
      expect(mockFetch).toHaveBeenCalledTimes(2);
    });
  });

  describe("force: true", () => {
    it("ignores ETag and syncs all sets", async () => {
      const setsPayload = makeSetsResponse([
        { cardCount: 252, id: LIVE_SET_ID, name: "Surging Sparks" },
      ]);

      mockFetch.mockResolvedValueOnce({
        headers: new Headers({ etag: 'W/"same"' }),
        json: () => Promise.resolve(setsPayload),
        ok: true,
        status: 200,
      });

      mockFetch.mockResolvedValueOnce({
        json: () =>
          Promise.resolve(
            makeSetDetailsResponse(
              [{ id: "sv08-1", localId: "1", name: "Pikachu" }],
              { official: "SSP" }
            )
          ),
        ok: true,
        status: 200,
      });

      const rawUnits = await runDiscover(source, {
        lastRun: {
          completedAt: new Date(),
          errors: [],
          id: "run-1",
          itemsFailed: 0,
          itemsProcessed: 252,
          source: "tcgdex",
          startedAt: new Date(),
          status: "completed",
          watermark: {
            cardCounts: { [LIVE_SET_ID]: 252 }, // same count
            setMappings: { [LIVE_SET_ID]: "SSP" },
            setsEtag: 'W/"same"', // same ETag
            syncedAt: "2025-01-01T00:00:00Z",
          },
        },
        params: { force: true },
      });

      // Force bypasses both ETag and card count delta
      expect(unitsOf(rawUnits)).toHaveLength(2);
      expect(unitsOf(rawUnits)[0]).toMatchObject({ id: "set:sv08", metadata: { contentType: "set", liveCode: "SSP" } });
      expect(unitsOf(rawUnits)[1]).toMatchObject({ metadata: { liveCode: "SSP" } });

      // Should NOT have sent If-None-Match
      const fetchCall = mockFetch.mock.calls[0];
      const headers = fetchCall[1]?.headers ?? {};
      expect(headers).not.toHaveProperty("If-None-Match");
    });
  });

  describe("setLimit override", () => {
    it("caps the number of sets processed", async () => {
      const setsPayload = makeSetsResponse([
        { cardCount: 252, id: LIVE_SET_ID, name: "Surging Sparks" },
        { cardCount: 200, id: "me04", name: "Chaos Rising" },
      ]);

      mockFetch.mockResolvedValueOnce({
        headers: new Headers({ etag: 'W/"x"' }),
        json: () => Promise.resolve(setsPayload),
        ok: true,
        status: 200,
      });

      mockFetch.mockResolvedValueOnce({
        json: () =>
          Promise.resolve(
            makeSetDetailsResponse(
              [{ id: "sv08-1", localId: "1", name: "Pikachu" }],
              { official: "SSP" }
            )
          ),
        ok: true,
        status: 200,
      });

      const rawUnits = await runDiscover(source, {
        lastRun: null,
        params: { setLimit: 1 }, // Only 1 set
      });

      // Only first set processed (1 set unit + 1 card)
      expect(unitsOf(rawUnits)).toHaveLength(2);
      expect(unitsOf(rawUnits)[0]).toMatchObject({ id: "set:sv08", metadata: { contentType: "set", liveCode: "SSP" } });
      expect(unitsOf(rawUnits)[1]).toMatchObject({ metadata: { liveCode: "SSP", setId: LIVE_SET_ID } });

      // /sets + /sets/sv08 only (not me04)
      expect(mockFetch).toHaveBeenCalledTimes(2);
    });
  });

  describe("work", () => {
    it("writes extended card fields (evolveFrom, weaknesses, resistances, suffix, dexId) into the BQ row", async () => {
      let writtenMetadata: unknown;

      const bqIngest: BigQueryIngest = {
        loadItems: () => Effect.succeed({ insertedCount: 1, skippedCount: 0 }),
        mergeItems: (items) => {
          writtenMetadata = items[0]?.metadata ?? null;
          return Effect.succeed({ insertedCount: 0, mergedCount: 1, updatedCount: 1 });
        },
      };
      const capturingSource = makeTcgdexCardSource({ bqIngest });

      mockFetch.mockResolvedValueOnce({
        json: () =>
          Promise.resolve({
            attacks: [{ cost: ["Water", "Water", "Colorless"], damage: "200+", effect: "If your opponent's Active Pokémon already has any damage counters on it, this attack does 200 more damage.", name: "Mortal Crunch" }],
            category: "Pokemon",
            dexId: [160],
            evolveFrom: "Croconaw",
            hp: 370,
            id: "me02.5-274",
            localId: "274",
            name: "Mega Feraligatr ex",
            regulationMark: "J",
            resistances: [{ type: "Water", value: "-30" }],
            retreat: 3,
            stage: "Stage2",
            suffix: "ex",
            types: ["Water"],
            weaknesses: [{ type: "Lightning", value: "×2" }],
          }),
        ok: true,
        status: 200,
      });

      const result = await Effect.runPromise(
        capturingSource.work(
          chunkUnit({
            id: "me02.5-274",
            metadata: { contentType: "card", liveCode: "ASC", setId: "me02.5", setName: "Ascended Heroes" },
          }),
          { runId: "run-test", source: "tcgdex" },
        ),
      );

      expect(result.rowsWritten).toBe(1);
      expect(writtenMetadata).toMatchObject({
        dexId: [160],
        evolveFrom: "Croconaw",
        resistances: [{ type: "Water", value: "-30" }],
        suffix: "ex",
        weaknesses: [{ type: "Lightning", value: "×2" }],
      });
    });

    it("writes a whole chunk in ONE batched mergeItems call", async () => {
      const calls: unknown[][] = [];
      const bqIngest = {
        loadItems: () => Effect.succeed({ insertedCount: 0, skippedCount: 0 }),
        mergeItems: (rows: unknown[]) => {
          calls.push(rows);
          return Effect.succeed({ insertedCount: 0, mergedCount: rows.length, updatedCount: 0 });
        },
      };

      const cardJson = (id: string) => ({
        attacks: null, category: "Pokemon", dexId: [1], evolveFrom: null, hp: 70, id,
        localId: "1", name: `Card ${id}`, regulationMark: "J", resistances: null,
        retreat: 1, stage: null, suffix: null, types: ["Water"], weaknesses: null,
      });
      mockFetch
        .mockResolvedValueOnce({ json: () => Promise.resolve(cardJson("c1")), ok: true, status: 200 })
        .mockResolvedValueOnce({ json: () => Promise.resolve(cardJson("c2")), ok: true, status: 200 })
        .mockResolvedValueOnce({ json: () => Promise.resolve(cardJson("c3")), ok: true, status: 200 });

      // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- mock satisfies at call boundary
      const source = makeTcgdexCardSource({ bqIngest: bqIngest as never });
      const result = await Effect.runPromise(
        source.work(
          chunkUnit(
            { id: "c1", metadata: { contentType: "card", liveCode: "A", setId: "s1", setName: "S1" } },
            { id: "c2", metadata: { contentType: "card", liveCode: "A", setId: "s1", setName: "S1" } },
            { id: "c3", metadata: { contentType: "card", liveCode: "A", setId: "s1", setName: "S1" } },
          ),
          { runId: "run-batch", source: "tcgdex" },
        ),
      );

      expect(result.rowsWritten).toBe(3);
      // One DML MERGE job for the chunk, not one per card. tcgdex dispatched
      // 20,632 rows in a single production run, so this is the difference
      // between one job and 20,632.
      expect(calls).toHaveLength(1);
      expect(calls[0]).toHaveLength(3);
    });
  });
});