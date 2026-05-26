import { Effect } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { makeTcgdexCardSource } from "./tcgdex-card-source.js";

// --- Mocks ---

const mockBqIngest = {
  loadItems: vi.fn(() => Effect.succeed({ insertedCount: 1 })),
};

// Mock fetch globally
const mockFetch = vi.fn();

beforeEach(() => {
  vi.stubGlobal("fetch", mockFetch);
});

afterEach(() => {
  vi.restoreAllMocks();
});

// --- Helpers ---

const MAPPED_SET_ID = "sv08"; // This set exists in TCGDEX_TO_LIVE
const UNMAPPED_SET_ID = "base1"; // This set is NOT in TCGDEX_TO_LIVE

/** Create a set details response with card stubs */
function makeSetDetailsResponse(cards: { id: string; localId: string; name: string }[]) {
  return { cards };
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

// --- Tests ---

describe("tcgdex-card-source discover", () => {
  // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- mock satisfies at call boundary
  const source = makeTcgdexCardSource({ bqIngest: mockBqIngest as never });

  describe("first run (no watermark)", () => {
    it("syncs all mapped sets", async () => {
      const setsPayload = makeSetsResponse([
        { cardCount: 252, id: MAPPED_SET_ID, name: "Surging Sparks" },
        { cardCount: 102, id: UNMAPPED_SET_ID, name: "Base Set" },
      ]);

      // /sets endpoint
      mockFetch.mockResolvedValueOnce({
        headers: new Headers({ etag: 'W/"abc123"' }),
        json: () => Promise.resolve(setsPayload),
        ok: true,
        status: 200,
      });

      // /sets/sv08 details
      mockFetch.mockResolvedValueOnce({
        json: () =>
          Promise.resolve(
            makeSetDetailsResponse([
              { id: "sv08-1", localId: "1", name: "Pikachu" },
              { id: "sv08-2", localId: "2", name: "Charizard" },
            ])
          ),
        ok: true,
        status: 200,
      });

      const units = await runDiscover(source, {
        lastRun: null, // First run — no watermark
        params: {},
      });

      expect(units).toHaveLength(2);
      expect(units[0]).toMatchObject({ id: "sv08-1", metadata: { setId: MAPPED_SET_ID } });
      expect(units[1]).toMatchObject({ id: "sv08-2", metadata: { setId: MAPPED_SET_ID } });

      // Should NOT have fetched details for unmapped base1
      expect(mockFetch).toHaveBeenCalledTimes(2); // /sets + /sets/sv08
    });
  });

  describe("304 Not Modified (catalog unchanged)", () => {
    it("returns empty array when ETag matches", async () => {
      mockFetch.mockResolvedValueOnce({
        headers: new Headers(),
        ok: false,
        status: 304,
      });

      const units = await runDiscover(source, {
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
            cardCounts: { [MAPPED_SET_ID]: 252 },
            setsEtag: 'W/"abc123"',
            syncedAt: "2025-01-01T00:00:00Z",
          },
        },
        params: {},
      });

      expect(units).toHaveLength(0);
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
    it("only syncs sets with changed card counts", async () => {
      const setsPayload = makeSetsResponse([
        { cardCount: 252, id: MAPPED_SET_ID, name: "Surging Sparks" }, // unchanged
        { cardCount: 200, id: "sv09", name: "Journey Together" }, // new set
      ]);

      // /sets endpoint — 200 (ETag changed)
      mockFetch.mockResolvedValueOnce({
        headers: new Headers({ etag: 'W/"newetag"' }),
        json: () => Promise.resolve(setsPayload),
        ok: true,
        status: 200,
      });

      // /sets/sv09 details (only new set should be fetched)
      mockFetch.mockResolvedValueOnce({
        json: () =>
          Promise.resolve(
            makeSetDetailsResponse([
              { id: "sv09-1", localId: "1", name: "Eevee" },
            ])
          ),
        ok: true,
        status: 200,
      });

      const units = await runDiscover(source, {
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
            cardCounts: { [MAPPED_SET_ID]: 252 }, // sv08 unchanged at 252
            setsEtag: 'W/"oldetag"',
            syncedAt: "2025-01-01T00:00:00Z",
          },
        },
        params: {},
      });

      // Only the new set's cards
      expect(units).toHaveLength(1);
      expect(units[0]).toMatchObject({ id: "sv09-1", metadata: { setId: "sv09" } });

      // /sets + /sets/sv09 (NOT /sets/sv08 since it's unchanged)
      expect(mockFetch).toHaveBeenCalledTimes(2);
    });
  });

  describe("force: true", () => {
    it("ignores ETag and syncs all sets", async () => {
      const setsPayload = makeSetsResponse([
        { cardCount: 252, id: MAPPED_SET_ID, name: "Surging Sparks" },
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
            makeSetDetailsResponse([{ id: "sv08-1", localId: "1", name: "Pikachu" }])
          ),
        ok: true,
        status: 200,
      });

      const units = await runDiscover(source, {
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
            cardCounts: { [MAPPED_SET_ID]: 252 }, // same count
            setsEtag: 'W/"same"', // same ETag
            syncedAt: "2025-01-01T00:00:00Z",
          },
        },
        params: { force: true },
      });

      // Force bypasses both ETag and card count delta
      expect(units).toHaveLength(1);

      // Should NOT have sent If-None-Match
      const fetchCall = mockFetch.mock.calls[0];
      const headers = fetchCall[1]?.headers ?? {};
      expect(headers).not.toHaveProperty("If-None-Match");
    });
  });

  describe("setLimit override", () => {
    it("caps the number of sets processed", async () => {
      const setsPayload = makeSetsResponse([
        { cardCount: 252, id: MAPPED_SET_ID, name: "Surging Sparks" },
        { cardCount: 200, id: "sv09", name: "Journey Together" },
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
            makeSetDetailsResponse([{ id: "sv08-1", localId: "1", name: "Pikachu" }])
          ),
        ok: true,
        status: 200,
      });

      const units = await runDiscover(source, {
        lastRun: null,
        params: { setLimit: 1 }, // Only 1 set
      });

      // Only first mapped set processed
      expect(units).toHaveLength(1);
      expect(units[0]).toMatchObject({ metadata: { setId: MAPPED_SET_ID } });

      // /sets + /sets/sv08 only (not sv09)
      expect(mockFetch).toHaveBeenCalledTimes(2);
    });
  });
});
