import type { IngestRun } from "@pokedojo/ingest-framework";

import { Effect } from "effect";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { BigQueryIngest } from "../bigquery/ingest.js";

import { makeLimitlessDecklistSource } from "./limitless-decklist-source.js";

// Minimal mock for BigQueryIngest
const mockBqIngest = { // eslint-disable-line @typescript-eslint/consistent-type-assertions -- partial mock
  mergeItems: vi.fn(() => Effect.succeed({ mergedCount: 1 })),
} as unknown as BigQueryIngest & { mergeItems: ReturnType<typeof vi.fn> };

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

const DEFAULT_DECK = {
  archetype: "Dragapult Dusknoir",
  country: "JP",
  deck_id: "27431",
  placement: 1,
  player: "Hiromu Sasaki",
  variant_id: 3,
  variant_name: "Dragapult Dusknoir",
};

const SECOND_DECK = {
  archetype: "Charizard",
  country: "US",
  deck_id: "27432",
  placement: 2,
  player: "John Smith",
  variant_id: 2,
  variant_name: "Charizard Pidgeot",
};

describe("limitless-decklists source", () => {
  afterEach(() => {
    // Belt-and-braces: an assertion that throws mid-test must not leak a
    // stubbed global into the tests that follow it.
    vi.unstubAllGlobals();
  });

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
      // ONE unit per tournament. TOURNAMENTS_HTML lists the same 2 tournaments
      // under all 4 tier queries, so a naive implementation scraped each
      // tournament's standings 4x and emitted one unit per deck — 16 units for 2
      // real tournaments. One production run did exactly this at 43x for a
      // single tournament. Now: 2 units, each carrying its decks, written in one
      // batched MERGE instead of one ~20s DML job per row.
      expect(units.length).toBe(2);
      expect(units.map((u) => u.id)).toEqual(["550", "548"]);
      expect(units[0].metadata).toMatchObject({
        date: "2026-05-23",
        event_tier: "worlds",
        name: "Regional Melbourne",
        player_count: 959,
        tournament_url: "https://limitlesstcg.com/tournaments/550",
      });
      // The unit carries every deck of the tournament. The third standings row
      // has no deck list link, so it is excluded.
      expect(units[0].metadata).toMatchObject({ players: [
        {
          archetype: "Dragapult Dusknoir",
          country: "JP",
          deck_id: "27431",
          placement: 1,
          player: "Hiromu Sasaki",
          variant_id: 3,
          variant_name: "Dragapult Dusknoir",
        },
        {
          archetype: "Charizard",
          country: "US",
          deck_id: "27432",
          placement: 2,
          player: "John Smith",
          variant_id: 2,
          variant_name: "Charizard Pidgeot",
        },
      ] });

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
      expect(units[0].metadata).toMatchObject({ players: [
        expect.objectContaining({ archetype: "Dragapult", variant_id: null, variant_name: "Dragapult" }),
      ] });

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
        watermark: { processedIds: ["550", "548"] },
      };

      const source = makeLimitlessDecklistSource({ bqIngest: mockBqIngest });
      const units = await Effect.runPromise(
        source.discover({ lastRun, params: {} })
      );

      // Both tournaments already processed → 0 new. The watermark tracks
      // tournament ids, which is what a work unit now represents.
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

      // Only the second tournament yields a unit (first failed gracefully)
      expect(units.length).toBe(1);
      expect(units[0].metadata).toMatchObject({ name: "Regional Charlotte" });

      vi.unstubAllGlobals();
    });
  });

  describe("work", () => {
    function tournamentUnit(players: readonly Record<string, unknown>[] = [DEFAULT_DECK]) {
      return {
        id: "550",
        metadata: {
          date: "2026-05-23",
          event_tier: "regional",
          name: "Regional Melbourne",
          player_count: 959,
          players,
          tournament_url: "https://limitlesstcg.com/tournaments/550",
        },
      };
    }

    const WORK_CTX = { runId: "test-run", source: "limitless-decklists" };

    it("parses deck list cards with categories", async () => {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
        ok: true,
        text: () => Promise.resolve(DECKLIST_HTML),
      }));
      mockBqIngest.mergeItems.mockClear();

      const source = makeLimitlessDecklistSource({ bqIngest: mockBqIngest });
      const result = await Effect.runPromise(source.work(tournamentUnit(), WORK_CTX));

      expect(result.rowsWritten).toBe(1);
      const row = mockBqIngest.mergeItems.mock.calls[0][0][0];
      expect(row.content_type).toBe("deck_list");
      expect(row.source).toBe("limitless");
      expect(row.category).toBe("meta-analysis");
      expect(row.title).toContain("Dragapult");
      expect(row.title).toContain("Hiromu Sasaki");
      expect(row.metadata.cards.length).toBeGreaterThan(0);
      expect(row.metadata.cards.map((c: { category: string }) => c.category)).toContain("pokemon");
    });

    it("writes the whole tournament in ONE batched mergeItems call", async () => {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
        ok: true,
        text: () => Promise.resolve(DECKLIST_HTML),
      }));
      mockBqIngest.mergeItems.mockClear();

      const source = makeLimitlessDecklistSource({ bqIngest: mockBqIngest });
      const result = await Effect.runPromise(
        source.work(tournamentUnit([DEFAULT_DECK, SECOND_DECK]), WORK_CTX),
      );

      expect(result.rowsWritten).toBe(2);
      // One DML MERGE job for the tournament, not one per deck.
      expect(mockBqIngest.mergeItems).toHaveBeenCalledTimes(1);
      const [rows, keys] = mockBqIngest.mergeItems.mock.calls[0];
      expect(rows).toHaveLength(2);
      expect(keys).toEqual(["source_item_id", "source", "content_type"]);
      expect(rows.map((r: { source_item_id: string }) => r.source_item_id)).toEqual(["27431", "27432"]);
    });

    it("keeps row_id stable across runs so de-duplication can engage", async () => {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
        ok: true,
        text: () => Promise.resolve(DECKLIST_HTML),
      }));
      mockBqIngest.mergeItems.mockClear();

      const source = makeLimitlessDecklistSource({ bqIngest: mockBqIngest });
      await Effect.runPromise(source.work(tournamentUnit(), WORK_CTX));
      const first = mockBqIngest.mergeItems.mock.calls[0][0][0].row_id;

      mockBqIngest.mergeItems.mockClear();
      await Effect.runPromise(
        source.work(tournamentUnit(), { runId: "other-run", source: "limitless-decklists" }),
      );
      const second = mockBqIngest.mergeItems.mock.calls[0][0][0].row_id;

      // run_id still records provenance; row_id must not (ADR 0010, rule 2).
      expect(first).toBe("limitless:deck:27431");
      expect(second).toBe(first);
      const rows = mockBqIngest.mergeItems.mock.calls[0][0];
      expect(rows[0].run_id).toBe("other-run");
    });

    it("persists variant_id and variant_name onto the BQ row", async () => {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
        ok: true,
        text: () => Promise.resolve(DECKLIST_HTML),
      }));
      mockBqIngest.mergeItems.mockClear();

      const source = makeLimitlessDecklistSource({ bqIngest: mockBqIngest });
      await Effect.runPromise(source.work(tournamentUnit(), WORK_CTX));

      const row = mockBqIngest.mergeItems.mock.calls[0][0][0];
      expect(row.metadata.variant_id).toBe(3);
      expect(row.metadata.variant_name).toBe("Dragapult Dusknoir");
    });

    it("falls back variant_name to archetype when metadata lacks it (backward compat)", async () => {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
        ok: true,
        text: () => Promise.resolve(DECKLIST_HTML),
      }));
      mockBqIngest.mergeItems.mockClear();

      const source = makeLimitlessDecklistSource({ bqIngest: mockBqIngest });
      const legacyUnit = {
        id: "550",
        metadata: {
          date: "2026-05-23",
          name: "Regional Melbourne",
          player_count: 959,
          players: [{ ...DEFAULT_DECK, variant_id: undefined, variant_name: undefined }],
          tournament_url: "https://limitlesstcg.com/tournaments/550",
        },
      };
      await Effect.runPromise(source.work(legacyUnit, WORK_CTX));

      const row = mockBqIngest.mergeItems.mock.calls[0][0][0];
      expect(row.metadata.variant_name).toBe("Dragapult Dusknoir");
    });

    it("handles HTTP errors in work with WorkError", async () => {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 404 }));
      mockBqIngest.mergeItems.mockClear();

      const source = makeLimitlessDecklistSource({ bqIngest: mockBqIngest });
      const exit = await Effect.runPromiseExit(source.work(tournamentUnit(), WORK_CTX));

      expect(exit._tag).toBe("Failure");
      expect(mockBqIngest.mergeItems).not.toHaveBeenCalled();
    });

    it("generates title with ordinal suffix", async () => {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
        ok: true,
        text: () => Promise.resolve(DECKLIST_HTML),
      }));
      mockBqIngest.mergeItems.mockClear();

      const source = makeLimitlessDecklistSource({ bqIngest: mockBqIngest });
      await Effect.runPromise(source.work(tournamentUnit(), WORK_CTX));

      const row = mockBqIngest.mergeItems.mock.calls[0][0][0];
      expect(row.title).toContain("1st");
      expect(row.title).toContain("Regional Melbourne");
    });
  });

    it("collapses a deck listed twice in the same standings page to one unit", async () => {
      // Real Limitless behaviour: the same deck id appears on more than one
      // standings row (a player registering an identical list for two classes).
      // Without dedup each duplicate became its own fetch, its own row, and — in
      // a batched tournament unit — a row the MERGE had to collapse again.
      // Production logged "collapsed 124 duplicate row(s)" for a single batch
      // before this was fixed.
      const duplicatedDeck = `
        <html><body><table>
          <tr data-rank="1" data-name="First Entry" data-country="JP" data-deck="Dragapult Dusknoir">
            <td><a href="/decks/list/27431">List</a></td>
          </tr>
          <tr data-rank="7" data-name="Same Deck Again" data-country="JP" data-deck="Dragapult Dusknoir">
            <td><a href="/decks/list/27431">List</a></td>
          </tr>
          <tr data-rank="2" data-name="Different Deck" data-country="US" data-deck="Charizard">
            <td><a href="/decks/list/27432">List</a></td>
          </tr>
        </table></body></html>`;

      const fetchMock = vi.fn()
        .mockResolvedValueOnce({ ok: true, text: () => Promise.resolve(TOURNAMENTS_HTML) })
        .mockResolvedValue({ ok: true, text: () => Promise.resolve(duplicatedDeck) });
      vi.stubGlobal("fetch", fetchMock);

      const source = makeLimitlessDecklistSource({ bqIngest: mockBqIngest });
      const units = await Effect.runPromise(source.discover({ lastRun: null, params: {} }));

      // players live inside the unit metadata, so assert on the shape rather than cast
      const metadata = units[0]?.metadata ?? {};
      const players = Array.isArray(metadata.players) ? metadata.players : [];
      const deckIds = players.map((p) => {
        if (p == null || typeof p !== "object") return "";
        const record: Record<string, unknown> = { ...p };
        return typeof record.deck_id === "string" ? record.deck_id : "";
      });
      // 3 standings rows -> 2 distinct decks
      expect(deckIds).toEqual(["27431", "27432"]);

      vi.unstubAllGlobals();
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
