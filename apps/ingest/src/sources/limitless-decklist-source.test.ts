import type { IngestRun } from "@pokedojo/ingest-framework";

import { Effect } from "effect";
import { describe, expect, it, vi } from "vitest";

import type { BigQueryIngest } from "../bigquery/ingest.js";

import { makeLimitlessDecklistSource } from "./limitless-decklist-source.js";

// Minimal mock for BigQueryIngest
const mockBqIngest = { // eslint-disable-line @typescript-eslint/consistent-type-assertions -- partial mock
  loadItems: vi.fn(() => Effect.succeed({ insertedCount: 1, skippedCount: 0 })),
} as unknown as BigQueryIngest & { loadItems: ReturnType<typeof vi.fn> };

// HTML fixture: tournament standings page with deck list links.
// Mirrors real Limitless markup: each row carries a coarse data-deck attribute
// AND a nested <a href="/decks/<archId>?variant=<n>"><span data-tooltip="<name>">
// deck-cell that carries the fine-grained variant classification (when Limitless
// has classified the list into a subvariant).
const STANDINGS_HTML = `
<html><body>
<table>
  <tr data-rank="1" data-name="Hiromu Sasaki" data-country="JP" data-deck="Dragapult Dusknoir">
    <td><a href="/decks/284?variant=3"><span data-tooltip="Dragapult Dusknoir"><img class="pokemon" src="dragapult.png" alt="dragapult"></span></a></td>
    <td><a href="/decks/list/27431">List</a></td>
  </tr>
  <tr data-rank="2" data-name="John Smith" data-country="US" data-deck="Charizard">
    <td><a href="/decks/295?variant=2"><span data-tooltip="Charizard Pidgeot"><img class="pokemon" src="charizard.png" alt="charizard"></span></a></td>
    <td><a href="/decks/list/27432">List</a></td>
  </tr>
  <tr data-rank="3" data-name="Jane Doe" data-country="GB" data-deck="Lugia">
    <td><a href="/decks/300"><span data-tooltip="Lugia"><img class="pokemon" src="lugia.png" alt="lugia"></span></a></td>
    <td>No list</td>
  </tr>
</table>
</body></html>`;

// HTML fixture: tournaments list page
const TOURNAMENTS_HTML = `
<html><body>
<table>
  <tr data-date="2026-05-23" data-country="AU" data-name="Regional Melbourne" data-format="standard" data-players="959" data-winner="JP-Hiromu Sasaki">
    <td><a href="/tournaments/550">Regional Melbourne</a></td>
  </tr>
  <tr data-date="2026-05-16" data-country="US" data-name="Regional Charlotte" data-format="standard" data-players="800" data-winner="US-Bob">
    <td><a href="/tournaments/548">Regional Charlotte</a></td>
  </tr>
</table>
</body></html>`;

// Deck list page HTML fixture
const DECKLIST_HTML = `
<html><head>
<meta name="description" content="Dragapult decklist by Hiromu Sasaki - 1st Place Regional Melbourne - 23rd May 2026">
</head><body>
<div class="decklist-column">
  <div class="decklist-column-heading">Pokémon (18)</div>
  <div class="decklist-card" data-set="TWM" data-number="128" data-lang="en">
    <span class="card-count">4</span>
    <span class="card-name">Dreepy</span>
  </div>
  <div class="decklist-card" data-set="TWM" data-number="130" data-lang="en">
    <span class="card-count">3</span>
    <span class="card-name">Dragapult ex</span>
  </div>
</div>
<div class="decklist-column">
  <div class="decklist-column-heading">Trainer (14)</div>
  <div class="decklist-card" data-set="MEG" data-number="119" data-lang="en">
    <span class="card-count">4</span>
    <span class="card-name">Lillie's Determination</span>
  </div>
</div>
<div class="decklist-column">
  <div class="decklist-column-heading">Energy (8)</div>
  <div class="decklist-card" data-set="MEE" data-number="2" data-lang="en" data-basic-energy>
    <span class="card-count">3</span>
    <span class="card-name">Fire Energy</span>
  </div>
</div>
</body></html>`;

describe("limitless-decklists source", () => {
  describe("metadata", () => {
    it("has correct source name", () => {
      const source = makeLimitlessDecklistSource({ bqIngest: mockBqIngest });
      expect(source.name).toBe("limitless-decklists");
    });
  });

  describe("discover", () => {
    it("extracts deck list IDs from tournament standings pages", async () => {
      // Mock fetch: first call returns tournament list, subsequent calls return standings
      const fetchMock = vi.fn()
        .mockResolvedValueOnce({ ok: true, text: () => Promise.resolve(TOURNAMENTS_HTML) })
        .mockResolvedValueOnce({ ok: true, text: () => Promise.resolve(TOURNAMENTS_HTML) })
        .mockResolvedValueOnce({ ok: true, text: () => Promise.resolve(TOURNAMENTS_HTML) })
        .mockResolvedValueOnce({ ok: true, text: () => Promise.resolve(TOURNAMENTS_HTML) })
        .mockResolvedValue({ ok: true, text: () => Promise.resolve(STANDINGS_HTML) });
      vi.stubGlobal("fetch", fetchMock);

      const source = makeLimitlessDecklistSource({ bqIngest: mockBqIngest });
      const units = await Effect.runPromise(
        source.discover({ lastRun: null, params: {} })
      );

      expect(fetchMock.mock.calls.filter((call) => String(call[0]).includes("/tournaments?type=")).map((call) => call[0])).toEqual([
        "https://limitlesstcg.com/tournaments?type=worlds&format=standard&time=3months",
        "https://limitlesstcg.com/tournaments?type=international&format=standard&time=3months",
        "https://limitlesstcg.com/tournaments?type=regional&format=standard&time=3months",
        "https://limitlesstcg.com/tournaments?type=special&format=standard&time=3months",
      ]);
      expect(units.length).toBe(16);
      expect(units[0].id).toBe("27431");
      expect(units[0].metadata).toMatchObject({
        archetype: "Dragapult Dusknoir",
        event_tier: "worlds",
        placement: 1,
        platform: "official",
        player: "Hiromu Sasaki",
        player_count: 959,
        tournament_id: "550",
        tournament_url: "https://limitlesstcg.com/tournaments/550",
        variant_id: 3,
        variant_name: "Dragapult Dusknoir",
      });

      // Second unit — same tournament, different player/variant
      expect(units[1].metadata).toMatchObject({
        archetype: "Charizard",
        variant_id: 2,
        variant_name: "Charizard Pidgeot",
      });

      vi.unstubAllGlobals();
    });

    it("captures variant_name from tooltip even when the deck link has no ?variant param", async () => {
      // Real Limitless behaviour: multi-variant archetypes (e.g. Dragapult) leave
      // rows Limitless has not sub-classified with a bare /decks/<id> link and a
      // data-tooltip that equals the coarse archetype. We still want variant_name
      // populated (mirrors archetype) so downstream cohort filters can be uniform.
      const singleRow = `
        <html><body><table>
          <tr data-rank="10" data-name="Untagged Player" data-country="US" data-deck="Dragapult">
            <td><a href="/decks/284"><span data-tooltip="Dragapult"><img class="pokemon" src="dragapult.png" alt="dragapult"></span></a></td>
            <td><a href="/decks/list/28250">List</a></td>
          </tr>
        </table></body></html>`;
      const singleTourney = `
        <html><body><table>
          <tr data-date="2026-05-23" data-name="Regional Melbourne">
            <td><a href="/tournaments/550">Regional Melbourne</a></td>
          </tr>
        </table></body></html>`;
      const emptyTourney = "<html><body><table></table></body></html>";

      const fetchMock = vi.fn()
        .mockResolvedValueOnce({ ok: true, text: () => Promise.resolve(singleTourney) })
        .mockResolvedValueOnce({ ok: true, text: () => Promise.resolve(emptyTourney) })
        .mockResolvedValueOnce({ ok: true, text: () => Promise.resolve(emptyTourney) })
        .mockResolvedValueOnce({ ok: true, text: () => Promise.resolve(emptyTourney) })
        .mockResolvedValueOnce({ ok: true, text: () => Promise.resolve(singleRow) });
      vi.stubGlobal("fetch", fetchMock);

      const source = makeLimitlessDecklistSource({ bqIngest: mockBqIngest });
      const units = await Effect.runPromise(
        source.discover({ lastRun: null, params: {} })
      );

      expect(units.length).toBe(1);
      expect(units[0].metadata).toMatchObject({
        archetype: "Dragapult",
        variant_id: null,
        variant_name: "Dragapult",
      });

      vi.unstubAllGlobals();
    });

    it("filters out already-processed deck IDs via watermark", async () => {
      const fetchMock = vi.fn()
        .mockResolvedValueOnce({ ok: true, text: () => Promise.resolve(TOURNAMENTS_HTML) })
        .mockResolvedValue({ ok: true, text: () => Promise.resolve(STANDINGS_HTML) });
      vi.stubGlobal("fetch", fetchMock);

      const lastRun: IngestRun = {
        completedAt: new Date(),
        errors: [],
        id: "prev-run",
        itemsFailed: 0,
        itemsProcessed: 2,
        source: "limitless-decklists",
        startedAt: new Date(),
        status: "completed",
        watermark: { processedIds: ["27431", "27432"] },
      };

      const source = makeLimitlessDecklistSource({ bqIngest: mockBqIngest });
      const units = await Effect.runPromise(
        source.discover({ lastRun, params: {} })
      );

      // All 4 IDs from both tournaments already processed → 0 new
      expect(units.length).toBe(0);

      vi.unstubAllGlobals();
    });

    it("handles fetch failures with DiscoverError", async () => {
      vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("Network error")));

      const source = makeLimitlessDecklistSource({ bqIngest: mockBqIngest });
      const result = await Effect.runPromiseExit(
        source.discover({ lastRun: null, params: {} })
      );

      expect(result._tag).toBe("Failure");
      vi.unstubAllGlobals();
    });

    it("skips tournaments where standings fetch fails", async () => {
      const fetchMock = vi.fn()
        .mockResolvedValueOnce({ ok: true, text: () => Promise.resolve(TOURNAMENTS_HTML) })
        .mockResolvedValueOnce({ ok: true, text: () => Promise.resolve("<html><body><table></table></body></html>") })
        .mockResolvedValueOnce({ ok: true, text: () => Promise.resolve("<html><body><table></table></body></html>") })
        .mockResolvedValueOnce({ ok: true, text: () => Promise.resolve("<html><body><table></table></body></html>") })
        // First tournament returns 500
        .mockResolvedValueOnce({ ok: false, status: 500 })
        // Second tournament returns standings
        .mockResolvedValueOnce({ ok: true, text: () => Promise.resolve(STANDINGS_HTML) });
      vi.stubGlobal("fetch", fetchMock);

      const source = makeLimitlessDecklistSource({ bqIngest: mockBqIngest });
      const units = await Effect.runPromise(
        source.discover({ lastRun: null, params: {} })
      );

      // Only 2 from second tournament (first failed gracefully)
      expect(units.length).toBe(2);
      expect(units[0].metadata).toMatchObject({ tournament_id: "548" });

      vi.unstubAllGlobals();
    });
  });

  describe("work", () => {
    it("parses deck list cards with categories", async () => {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
        ok: true,
        text: () => Promise.resolve(DECKLIST_HTML),
      }));
      mockBqIngest.loadItems.mockClear();

      const source = makeLimitlessDecklistSource({ bqIngest: mockBqIngest });
      const result = await Effect.runPromise(
        source.work(
          {
            id: "27431",
            metadata: {
              archetype: "Dragapult",
              country: "JP",
              event_tier: "regional",
              placement: 1,
              platform: "official",
              player: "Hiromu Sasaki",
              player_count: 959,
              tournament_date: "2026-05-23",
              tournament_id: "550",
              tournament_name: "Regional Melbourne",
              tournament_url: "https://limitlesstcg.com/tournaments/550",
            },
          },
          { runId: "test-run", source: "limitless-decklists" }
        )
      );

      expect(result.rowsWritten).toBe(1);
      const loadCall = mockBqIngest.loadItems.mock.calls[0];
      const row = loadCall[0][0];
      expect(row.content_type).toBe("deck_list");
      expect(row.source).toBe("limitless");
      expect(row.category).toBe("meta-analysis");
      expect(row.title).toContain("Dragapult");
      expect(row.title).toContain("Hiromu Sasaki");
      expect(row.metadata.cards).toHaveLength(4);
      expect(row.metadata.cards[0]).toMatchObject({ category: "pokemon", count: 4, name: "Dreepy", number: "128", set: "TWM" });
      expect(row.metadata.cards[2]).toMatchObject({ category: "trainer", count: 4, name: "Lillie's Determination" });
      expect(row.metadata.cards[3]).toMatchObject({ category: "energy", count: 3, name: "Fire Energy" });
      expect(row.metadata.total_cards).toBe(14);
      expect(row.metadata.deck_image_url).toBe("https://s3.limitlesstcg.com/decklists/27431.png");
      expect(row.metadata.event_tier).toBe("regional");
      expect(row.metadata.platform).toBe("official");
      expect(row.metadata.player_count).toBe(959);
      expect(row.metadata.tournament_url).toBe("https://limitlesstcg.com/tournaments/550");

      vi.unstubAllGlobals();
    });

    it("persists variant_id and variant_name onto the BQ row from unit metadata", async () => {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
        ok: true,
        text: () => Promise.resolve(DECKLIST_HTML),
      }));
      mockBqIngest.loadItems.mockClear();

      const source = makeLimitlessDecklistSource({ bqIngest: mockBqIngest });
      await Effect.runPromise(
        source.work(
          {
            id: "27431",
            metadata: {
              archetype: "Dragapult Dusknoir",
              country: "JP",
              placement: 1,
              player: "Hiromu Sasaki",
              tournament_date: "2026-05-23",
              tournament_id: "550",
              tournament_name: "Regional Melbourne",
              variant_id: 3,
              variant_name: "Dragapult Dusknoir",
            },
          },
          { runId: "test-run", source: "limitless-decklists" }
        )
      );

      const row = mockBqIngest.loadItems.mock.calls[0][0][0];
      expect(row.metadata.variant_id).toBe(3);
      expect(row.metadata.variant_name).toBe("Dragapult Dusknoir");

      vi.unstubAllGlobals();
    });

    it("falls back variant_name to archetype when unit metadata lacks it (backward compat)", async () => {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
        ok: true,
        text: () => Promise.resolve(DECKLIST_HTML),
      }));
      mockBqIngest.loadItems.mockClear();

      const source = makeLimitlessDecklistSource({ bqIngest: mockBqIngest });
      await Effect.runPromise(
        source.work(
          {
            id: "99998",
            metadata: {
              archetype: "Lugia",
              placement: 5,
              player: "Old Row",
              tournament_date: "2026-05-23",
              tournament_id: "550",
              tournament_name: "Regional Melbourne",
            },
          },
          { runId: "test-run", source: "limitless-decklists" }
        )
      );

      const row = mockBqIngest.loadItems.mock.calls[0][0][0];
      expect(row.metadata.variant_id).toBeNull();
      expect(row.metadata.variant_name).toBe("Lugia");

      vi.unstubAllGlobals();
    });
    it("handles HTTP errors in work with WorkError", async () => {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
        ok: false,
        status: 404,
      }));

      const source = makeLimitlessDecklistSource({ bqIngest: mockBqIngest });
      const result = await Effect.runPromiseExit(
        source.work(
          { id: "99999", metadata: {} },
          { runId: "test-run", source: "limitless-decklists" }
        )
      );

      expect(result._tag).toBe("Failure");
      vi.unstubAllGlobals();
    });

    it("generates title with ordinal suffix", async () => {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
        ok: true,
        text: () => Promise.resolve(DECKLIST_HTML),
      }));
      mockBqIngest.loadItems.mockClear();

      const source = makeLimitlessDecklistSource({ bqIngest: mockBqIngest });
      await Effect.runPromise(
        source.work(
          {
            id: "27432",
            metadata: {
              archetype: "Charizard",
              country: "US",
              placement: 2,
              player: "John Smith",
              tournament_date: "2026-05-16",
              tournament_id: "548",
              tournament_name: "Regional Charlotte",
            },
          },
          { runId: "test-run", source: "limitless-decklists" }
        )
      );

      const loadCall = mockBqIngest.loadItems.mock.calls[0];
      const row = loadCall[0][0];
      expect(row.title).toBe("Charizard by John Smith (2nd - Regional Charlotte)");

      vi.unstubAllGlobals();
    });
  });

  describe("computeWatermark", () => {
    it("accumulates processed IDs from discovery metadata", () => {
      const source = makeLimitlessDecklistSource({ bqIngest: mockBqIngest });
      const result = Effect.runSync(
        source.computeWatermark!({
          params: {},
          run: {
            completedAt: new Date(),
            errors: [],
            id: "run-1",
            itemsFailed: 0,
            itemsProcessed: 3,
            metadata: { discoveredIds: ["27431", "27432"] },
            source: "limitless-decklists",
            startedAt: new Date(),
            status: "completed",
            watermark: { processedIds: ["27400", "27401"], syncedAt: "2026-05-20T00:00:00Z" },
          },
          succeededIds: ["27431", "27432"],
        })
      );

      expect(result.processedIds).toEqual(["27400", "27401", "27431", "27432"]);
      expect(result.syncedAt).toBeDefined();
    });
  });
});
