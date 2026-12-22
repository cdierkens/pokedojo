import { Effect } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { makeLimitlessTournamentSource } from "./limitless-tournament-source.js";

// eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- test mock partial
const mockBqIngest = {
  appendItems: vi.fn(() => Effect.succeed({ appendedCount: 1, collapsedCount: 0 })),
} as unknown as Parameters<typeof makeLimitlessTournamentSource>[0]["bqIngest"] & {
  appendItems: ReturnType<typeof vi.fn>;
};

describe("limitless-tournaments source", () => {
  describe("discover", () => {
    beforeEach(() => {
      vi.stubGlobal("fetch", vi.fn());
    });
    afterEach(() => {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    });

    it("returns work units from official tournaments page", async () => {
      const html = `
        <table>
          <tr data-date="2025-05-20" data-name="Toronto Regional" data-players="800" data-winner="CA-John" data-country="CA">
            <td><a href="/tournaments/1234">Toronto Regional</a></td>
          </tr>
          <tr data-date="2025-05-15" data-name="Buenos Aires Special" data-players="300" data-winner="AR-Maria" data-country="AR">
            <td><a href="/tournaments/1235">Buenos Aires Special</a></td>
          </tr>
        </table>
      `;

      const mockFetch = vi.fn().mockResolvedValue({
        ok: true,
        text: () => Promise.resolve(html),
      });
      vi.stubGlobal("fetch", mockFetch);

      const source = makeLimitlessTournamentSource({ bqIngest: mockBqIngest });
      const units = await Effect.runPromise(
        source.discover({ lastRun: null, params: {} })
      );

      expect(units).toHaveLength(2);
      expect(units[0]!.id).toBe("1234");
      expect(units[0]!.metadata).toMatchObject({
        country: "CA",
        name: "Toronto Regional",
        players: "800",
        winner: "CA-John",
      });
      expect(units[1]!.id).toBe("1235");
    });

    it("filters tournaments already in watermark", async () => {
      const html = `
        <table>
          <tr data-date="2025-05-20" data-name="Toronto Regional" data-players="800" data-winner="CA-John" data-country="CA">
            <td><a href="/tournaments/1234">Toronto Regional</a></td>
          </tr>
        </table>
      `;

      const mockFetch = vi.fn().mockResolvedValue({
        ok: true,
        text: () => Promise.resolve(html),
      });
      vi.stubGlobal("fetch", mockFetch);

      const source = makeLimitlessTournamentSource({ bqIngest: mockBqIngest });
      const units = await Effect.runPromise(
        source.discover({
          lastRun: {
            completedAt: new Date("2025-05-21T00:00:00Z"),
            errors: [],
            id: "prev-run",
            itemsFailed: 0,
            itemsProcessed: 1,
            metadata: {},
            source: "limitless-tournaments",
            startedAt: new Date("2025-05-21T00:00:00Z"),
            status: "completed",
            watermark: { processedIds: ["1234"] },
          },
          params: {},
        })
      );

      expect(units).toHaveLength(0);
    });

    it("returns empty array on HTTP error", async () => {
      const mockFetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 500,
      });
      vi.stubGlobal("fetch", mockFetch);

      const source = makeLimitlessTournamentSource({ bqIngest: mockBqIngest });
      const result = await Effect.runPromiseExit(
        source.discover({ lastRun: null, params: {} })
      );

      expect(result._tag).toBe("Failure");
    });

    it("skips rows without tournament ID links", async () => {
      const html = `
        <table>
          <tr data-date="2025-05-20" data-name="Mystery Event" data-players="100" data-winner="" data-country="US">
            <td>No link here</td>
          </tr>
        </table>
      `;

      const mockFetch = vi.fn().mockResolvedValue({
        ok: true,
        text: () => Promise.resolve(html),
      });
      vi.stubGlobal("fetch", mockFetch);

      const source = makeLimitlessTournamentSource({ bqIngest: mockBqIngest });
      const units = await Effect.runPromise(
        source.discover({ lastRun: null, params: {} })
      );

      expect(units).toHaveLength(0);
    });
  });

  describe("computeWatermark", () => {
    it("accumulates processed ids from previous watermark and discovery metadata", async () => {
      const source = makeLimitlessTournamentSource({ bqIngest: mockBqIngest });
      const watermark = await Effect.runPromise(
        source.computeWatermark!({
          params: {},
          previousWatermark: {
            processedIds: ["100", "200"],
            syncedAt: "2025-05-20T00:00:00Z",
          },
          run: {
            completedAt: new Date("2025-05-21T00:00:00Z"),
            errors: [],
            id: "run-2",
            itemsFailed: 0,
            itemsProcessed: 1,
            metadata: { discoveredIds: ["300"] },
            source: "limitless-tournaments",
            startedAt: new Date("2025-05-21T00:00:00Z"),
            status: "completed",
          },
          succeededIds: ["300"],
        }),
      );

      expect(watermark.processedIds).toEqual(["100", "200", "300"]);
    });

    it("deduplicates overlapping previous and discovered ids", async () => {
      const source = makeLimitlessTournamentSource({ bqIngest: mockBqIngest });
      const watermark = await Effect.runPromise(
        source.computeWatermark!({
          params: {},
          previousWatermark: {
            processedIds: ["100", "200"],
            syncedAt: "2025-05-20T00:00:00Z",
          },
          run: {
            completedAt: new Date("2025-05-21T00:00:00Z"),
            errors: [],
            id: "run-3",
            itemsFailed: 0,
            itemsProcessed: 2,
            metadata: { discoveredIds: ["200", "300"] },
            source: "limitless-tournaments",
            startedAt: new Date("2025-05-21T00:00:00Z"),
            status: "completed",
          },
          succeededIds: ["200", "300"],
        }),
      );

      expect(watermark.processedIds).toEqual(["100", "200", "300"]);
    });
  });

  describe("work", () => {
    beforeEach(() => {
      vi.stubGlobal("fetch", vi.fn());
      mockBqIngest.appendItems.mockClear();
    });
    afterEach(() => {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    });

    it("fetches tournament detail and writes to BigQuery", async () => {
      const detailHtml = `
        <table>
          <tr data-rank="1" data-name="Alice" data-deck="Dragapult"><td>1</td><td>Alice</td></tr>
          <tr data-rank="2" data-name="Bob" data-deck="Charizard"><td>2</td><td>Bob</td></tr>
          <tr data-rank="3" data-name="Carol" data-deck="Lugia"><td>3</td><td>Carol</td></tr>
        </table>
      `;

      const mockFetch = vi.fn().mockResolvedValue({
        ok: true,
        text: () => Promise.resolve(detailHtml),
      });
      vi.stubGlobal("fetch", mockFetch);

      const source = makeLimitlessTournamentSource({ bqIngest: mockBqIngest });
      const result = await Effect.runPromise(
        source.work(
          {
            id: "1234",
            metadata: {
              country: "CA",
              date: "2025-05-20",
              name: "Toronto Regional",
              players: "800",
              winner: "CA-Alice",
            },
          },
          { runId: "test-run", source: "limitless-tournaments" }
        )
      );

      expect(result.rowsWritten).toBe(1);
      expect(mockBqIngest.appendItems).toHaveBeenCalledWith(
        expect.arrayContaining([
          expect.objectContaining({
            content_type: "tournament_result",
            source: "limitless",
            title: "Toronto Regional",
          }),
        ]),
      );

      // Verify top cut was parsed
      const calls = mockBqIngest.appendItems.mock.calls;
      expect(calls.length).toBeGreaterThan(0);
      const writtenRow = calls[calls.length - 1]![0]![0]!;
      // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- accessing opaque metadata from mock
      const metadata = writtenRow.metadata as Record<string, unknown>;
      // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- narrowing known structure
      const topCut = metadata.top_cut as { deck: string; name: string; placement: number }[];
      expect(topCut).toHaveLength(3);
      expect(topCut[0]).toEqual({ deck: "Dragapult", name: "Alice", placement: 1 });
    });

    it("extracts winner name from CC-Name format", async () => {
      const detailHtml = `<table><tr data-rank="1" data-name="Winner" data-deck="Charizard"><td>1</td><td>Winner</td></tr></table>`;
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
        ok: true,
        text: () => Promise.resolve(detailHtml),
      }));

      const source = makeLimitlessTournamentSource({ bqIngest: mockBqIngest });
      await Effect.runPromise(
        source.work(
          {
            id: "1234",
            metadata: {
              country: "US",
              date: "2025-05-20",
              name: "NAIC 2025",
              players: "1500",
              winner: "US-John Smith",
            },
          },
          { runId: "test-run", source: "limitless-tournaments" }
        )
      );

      const calls = mockBqIngest.appendItems.mock.calls;
      expect(calls.length).toBeGreaterThan(0);
      const writtenRow = calls[calls.length - 1]![0]![0]!;
      // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- accessing opaque metadata from mock
      const metadata = writtenRow.metadata as Record<string, unknown>;
      expect(metadata.winner).toBe("John Smith");
      expect(metadata.event_type).toBe("international");
    });

    it("fails with WorkError on HTTP error", async () => {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
        ok: false,
        status: 404,
      }));

      const source = makeLimitlessTournamentSource({ bqIngest: mockBqIngest });
      const result = await Effect.runPromiseExit(
        source.work(
          { id: "9999", metadata: { name: "Missing" } },
          { runId: "test-run", source: "limitless-tournaments" }
        )
      );

      expect(result._tag).toBe("Failure");
    });
  });

  describe("metadata", () => {
    it("has correct name", () => {
      const source = makeLimitlessTournamentSource({ bqIngest: mockBqIngest });
      expect(source.name).toBe("limitless-tournaments");
    });
  });
});
