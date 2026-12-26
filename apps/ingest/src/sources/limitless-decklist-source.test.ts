import type { BigQuery } from "@google-cloud/bigquery";
import type { IngestRun } from "@pokedojo/ingest-framework";

import { DiscoverError } from "@pokedojo/ingest-framework";
import { Effect } from "effect";
import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { BigQueryClient } from "../bigquery/client.js";
import type { BigQueryIngest } from "../bigquery/ingest.js";

import {
  loadExistingLimitlessDeckIds,
  makeLimitlessDecklistSource,
} from "./limitless-decklist-source.js";

// Minimal mock for BigQueryIngest
const mockBqIngest = { // eslint-disable-line @typescript-eslint/consistent-type-assertions -- partial mock
  appendItems: vi.fn(() => Effect.succeed({ appendedCount: 1, collapsedCount: 0 })),
} as unknown as BigQueryIngest & { appendItems: ReturnType<typeof vi.fn> };

const emptyExistingDeckIds = () => Effect.succeed(new Set<string>());

const makeSource = (
  overrides: Partial<Parameters<typeof makeLimitlessDecklistSource>[0]> = {},
) =>
  makeLimitlessDecklistSource({
    bqIngest: mockBqIngest,
    existingDeckIds: emptyExistingDeckIds,
    ...overrides,
  });

const hashedUnitId = (tournamentId: string, deckIds: readonly string[]) =>
  `${tournamentId}:${createHash("sha256").update([...deckIds].sort().join("|")).digest("hex").slice(0, 16)}`;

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

const TOURNAMENT_550_HTML = `
<html><body>
<table>
  <tr data-date="2026-05-23" data-country="AU" data-name="Regional Melbourne" data-format="standard" data-players="959" data-winner="JP-Hiromu Sasaki">
    <td><a href="/tournaments/550">Regional Melbourne</a></td>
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
      const source = makeSource();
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

      const source = makeSource();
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
      // batched append instead of one write per row.
      expect(units.length).toBe(2);
      expect(units.map((u) => u.id)).toEqual([
        hashedUnitId("550", ["27431", "27432"]),
        hashedUnitId("548", ["27431", "27432"]),
      ]);
      expect(units[0].metadata).toMatchObject({
        date: "2026-05-23",
        event_tier: "worlds",
        name: "Regional Melbourne",
        player_count: 959,
        tournament_id: "550",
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

      const source = makeSource();
      const units = await Effect.runPromise(
        source.discover({ lastRun: null, params: {} })
      );

      expect(units.length).toBe(1);
      expect(units[0].metadata).toMatchObject({ players: [
        expect.objectContaining({ archetype: "Dragapult", variant_id: null, variant_name: "Dragapult" }),
      ] });

      vi.unstubAllGlobals();
    });

    it("discovers only late-added decks when previous watermark has tournament ids", async () => {
      const fetchMock = vi.fn()
        .mockResolvedValueOnce({ ok: true, text: () => Promise.resolve(TOURNAMENT_550_HTML) })
        .mockResolvedValueOnce({ ok: true, text: () => Promise.resolve(TOURNAMENT_550_HTML) })
        .mockResolvedValueOnce({ ok: true, text: () => Promise.resolve(TOURNAMENT_550_HTML) })
        .mockResolvedValueOnce({ ok: true, text: () => Promise.resolve(TOURNAMENT_550_HTML) })
        .mockResolvedValue({ ok: true, text: () => Promise.resolve(STANDINGS_HTML) });
      vi.stubGlobal("fetch", fetchMock);

      const lastRun: IngestRun = {
        completedAt: new Date(),
        errors: [],
        id: "prev-run",
        itemsFailed: 0,
        itemsProcessed: 1,
        source: "limitless-decklists",
        startedAt: new Date(),
        status: "completed",
        watermark: { processedIds: ["550"] },
      };

      const source = makeSource({
        existingDeckIds: () => Effect.succeed(new Set(["27431"])),
      });
      const units = await Effect.runPromise(
        source.discover({ lastRun, params: {} })
      );

      expect(units).toHaveLength(1);
      expect(units[0].id).toBe(hashedUnitId("550", ["27432"]));
      expect(units[0].metadata).toMatchObject({
        players: [
          expect.objectContaining({ deck_id: "27432" }),
        ],
        tournament_id: "550",
      });
      vi.unstubAllGlobals();
    });

    it("skips tournaments when all deck ids already exist", async () => {
      const fetchMock = vi.fn()
        .mockResolvedValueOnce({ ok: true, text: () => Promise.resolve(TOURNAMENT_550_HTML) })
        .mockResolvedValueOnce({ ok: true, text: () => Promise.resolve(TOURNAMENT_550_HTML) })
        .mockResolvedValueOnce({ ok: true, text: () => Promise.resolve(TOURNAMENT_550_HTML) })
        .mockResolvedValueOnce({ ok: true, text: () => Promise.resolve(TOURNAMENT_550_HTML) })
        .mockResolvedValue({ ok: true, text: () => Promise.resolve(STANDINGS_HTML) });
      vi.stubGlobal("fetch", fetchMock);

      const source = makeSource({
        existingDeckIds: () => Effect.succeed(new Set(["27431", "27432"])),
      });
      const units = await Effect.runPromise(
        source.discover({ lastRun: null, params: {} })
      );

      expect(units).toEqual([]);
      vi.unstubAllGlobals();
    });

    it("filters previously processed hashed unit ids via watermark", async () => {
      const fetchMock = vi.fn()
        .mockResolvedValueOnce({ ok: true, text: () => Promise.resolve(TOURNAMENTS_HTML) })
        .mockResolvedValueOnce({ ok: true, text: () => Promise.resolve(TOURNAMENTS_HTML) })
        .mockResolvedValueOnce({ ok: true, text: () => Promise.resolve(TOURNAMENTS_HTML) })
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
        watermark: {
          processedIds: [
            hashedUnitId("550", ["27431", "27432"]),
            hashedUnitId("548", ["27431", "27432"]),
          ],
        },
      };

      const source = makeSource();
      const units = await Effect.runPromise(
        source.discover({ lastRun, params: {} })
      );

      expect(units).toEqual([]);
      vi.unstubAllGlobals();
    });

    it("fails closed when existing deck id lookup fails", async () => {
      const fetchMock = vi.fn();
      vi.stubGlobal("fetch", fetchMock);

      const source = makeSource({
        existingDeckIds: () =>
          Effect.fail(
            new DiscoverError({
              cause: new Error("bq down"),
              message: "lookup failed",
              source: "limitless-decklists",
            }),
          ),
      });
      const result = await Effect.runPromise(
        Effect.either(source.discover({ lastRun: null, params: {} })),
      );

      expect(result._tag).toBe("Left");
      if (result._tag === "Left") {
        expect(result.left).toBeInstanceOf(DiscoverError);
        expect(result.left.message).toBe("lookup failed");
        expect(result.left.source).toBe("limitless-decklists");
      }
      expect(fetchMock).not.toHaveBeenCalled();
      vi.unstubAllGlobals();
    });

    it("handles fetch failures with DiscoverError", async () => {
      vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("Network error")));

      const source = makeSource();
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

      const source = makeSource();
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
      mockBqIngest.appendItems.mockClear();

      const source = makeSource();
      const result = await Effect.runPromise(source.work(tournamentUnit(), WORK_CTX));

      expect(result.rowsWritten).toBe(1);
      const row = mockBqIngest.appendItems.mock.calls[0][0][0];
      expect(row.content_type).toBe("deck_list");
      expect(row.source).toBe("limitless");
      expect(row.category).toBe("meta-analysis");
      expect(row.metadata.platform).toBe("official");
      expect(row.title).toContain("Dragapult");
      expect(row.title).toContain("Hiromu Sasaki");
      expect(row.metadata.cards.length).toBeGreaterThan(0);
      expect(row.metadata.cards.map((c: { category: string }) => c.category)).toContain("pokemon");
    });

    it("preserves tournament_id for hashed unit ids and legacy units", async () => {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
        ok: true,
        text: () => Promise.resolve(DECKLIST_HTML),
      }));
      mockBqIngest.appendItems.mockClear();

      const source = makeSource();
      const hashedUnit = {
        id: hashedUnitId("550", ["27431"]),
        metadata: {
          date: "2026-05-23",
          event_tier: "regional",
          name: "Regional Melbourne",
          player_count: 959,
          players: [DEFAULT_DECK],
          tournament_id: "550",
          tournament_url: "https://limitlesstcg.com/tournaments/550",
        },
      };
      await Effect.runPromise(source.work(hashedUnit, WORK_CTX));
      expect(mockBqIngest.appendItems.mock.calls[0][0][0].metadata.tournament_id).toBe("550");

      mockBqIngest.appendItems.mockClear();
      await Effect.runPromise(source.work(tournamentUnit(), WORK_CTX));
      expect(mockBqIngest.appendItems.mock.calls[0][0][0].metadata.tournament_id).toBe("550");
    });

    it("writes the whole tournament in ONE batched appendItems call", async () => {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
        ok: true,
        text: () => Promise.resolve(DECKLIST_HTML),
      }));
      mockBqIngest.appendItems.mockClear();

      const source = makeSource();
      const result = await Effect.runPromise(
        source.work(tournamentUnit([DEFAULT_DECK, SECOND_DECK]), WORK_CTX),
      );

      expect(result.rowsWritten).toBe(2);
      // One append for the tournament, not one per deck.
      expect(mockBqIngest.appendItems).toHaveBeenCalledTimes(1);
      const [rows] = mockBqIngest.appendItems.mock.calls[0];
      expect(rows).toHaveLength(2);
      expect(rows.map((r: { source_item_id: string }) => r.source_item_id)).toEqual(["27431", "27432"]);
    });

    it("keeps row_id stable across runs so de-duplication can engage", async () => {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
        ok: true,
        text: () => Promise.resolve(DECKLIST_HTML),
      }));
      mockBqIngest.appendItems.mockClear();

      const source = makeSource();
      await Effect.runPromise(source.work(tournamentUnit(), WORK_CTX));
      const first = mockBqIngest.appendItems.mock.calls[0][0][0].row_id;

      mockBqIngest.appendItems.mockClear();
      await Effect.runPromise(
        source.work(tournamentUnit(), { runId: "other-run", source: "limitless-decklists" }),
      );
      const second = mockBqIngest.appendItems.mock.calls[0][0][0].row_id;

      // run_id still records provenance; row_id must not (ADR 0010, rule 2).
      expect(first).toBe("limitless:deck:27431");
      expect(second).toBe(first);
      const rows = mockBqIngest.appendItems.mock.calls[0][0];
      expect(rows[0].run_id).toBe("other-run");
    });

    it("persists variant_id and variant_name onto the BQ row", async () => {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
        ok: true,
        text: () => Promise.resolve(DECKLIST_HTML),
      }));
      mockBqIngest.appendItems.mockClear();

      const source = makeSource();
      await Effect.runPromise(source.work(tournamentUnit(), WORK_CTX));

      const row = mockBqIngest.appendItems.mock.calls[0][0][0];
      expect(row.metadata.variant_id).toBe(3);
      expect(row.metadata.variant_name).toBe("Dragapult Dusknoir");
    });

    it("falls back variant_name to archetype when metadata lacks it (backward compat)", async () => {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
        ok: true,
        text: () => Promise.resolve(DECKLIST_HTML),
      }));
      mockBqIngest.appendItems.mockClear();

      const source = makeSource();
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

      const row = mockBqIngest.appendItems.mock.calls[0][0][0];
      expect(row.metadata.variant_name).toBe("Dragapult Dusknoir");
    });

    it("handles HTTP errors in work with WorkError", async () => {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 404 }));
      mockBqIngest.appendItems.mockClear();

      const source = makeSource();
      const exit = await Effect.runPromiseExit(source.work(tournamentUnit(), WORK_CTX));

      expect(exit._tag).toBe("Failure");
      expect(mockBqIngest.appendItems).not.toHaveBeenCalled();
    });

    it("generates title with ordinal suffix", async () => {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
        ok: true,
        text: () => Promise.resolve(DECKLIST_HTML),
      }));
      mockBqIngest.appendItems.mockClear();

      const source = makeSource();
      await Effect.runPromise(source.work(tournamentUnit(), WORK_CTX));

      const row = mockBqIngest.appendItems.mock.calls[0][0][0];
      expect(row.title).toContain("1st");
      expect(row.title).toContain("Regional Melbourne");
    });
  });

    it("collapses a deck listed twice in the same standings page to one unit", async () => {
      // Real Limitless behaviour: the same deck id appears on more than one
      // standings row (a player registering an identical list for two classes).
      // Without dedup each duplicate became its own fetch and its own row.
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

      const source = makeSource();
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

  describe("loadExistingLimitlessDeckIds", () => {
    const row = {
      category: "meta-analysis",
      content_hash: "h1",
      content_type: "deck_list",
      ingested_at: { value: "2026-12-22T00:00:00.000Z" },
      metadata: { platform: "official" },
      published_at: null,
      row_id: "limitless:deck:27431",
      run_id: "run-1",
      source: "limitless",
      source_item_id: "27431",
      tags: [],
      title: "Dragapult by Hiromu Sasaki",
    };

    interface Captured {
      params?: Record<string, unknown>;
      query?: string;
    }

    function clientQuerying(result: Promise<unknown[]>, captured: Captured = {}): BigQueryClient {
      const instance = {
        query: (opts: { params: Record<string, unknown>; query: string }) => {
          captured.params = opts.params;
          captured.query = opts.query;
          return result.then((rows) => [rows]);
        },
      };
      // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- test mock: only query() is used
      return { dataset: "ds", instance: instance as unknown as BigQuery, table: "tbl" };
    }

    it("loads existing official decklist ids from latest raw items", async () => {
      const captured: Captured = {};
      const ids = await Effect.runPromise(
        loadExistingLimitlessDeckIds(clientQuerying(Promise.resolve([row]), captured)),
      );

      expect(ids).toEqual(new Set(["27431"]));
      expect(captured.params?.ri_sources).toEqual(["limitless"]);
      expect(captured.params?.ri_contentTypes).toEqual(["deck_list"]);
      expect(captured.params?.limit).toBe(100000);
      const sql = (captured.query ?? "").replace(/\s+/g, " ");
      expect(sql).toContain("JSON_VALUE(metadata, '$.platform') = 'official'");
      expect(sql).toContain("source IN UNNEST(@ri_sources)");
      expect(sql).toContain("content_type IN UNNEST(@ri_contentTypes)");
    });

    it("maps read and decode failures to DiscoverError", async () => {
      const readError = await Effect.runPromise(
        Effect.flip(loadExistingLimitlessDeckIds(clientQuerying(Promise.reject(new Error("bq down"))))),
      );
      expect(readError).toBeInstanceOf(DiscoverError);
      expect(readError.message).toContain("bq down");
      expect(readError.source).toBe("limitless-decklists");

      const decodeError = await Effect.runPromise(
        Effect.flip(
          loadExistingLimitlessDeckIds(
            clientQuerying(Promise.resolve([{ ...row, source: "not-a-source" }])),
          ),
        ),
      );
      expect(decodeError).toBeInstanceOf(DiscoverError);
      expect(decodeError.message).toContain("Failed to decode rows");
      expect(decodeError.source).toBe("limitless-decklists");
    });
  });

  describe("computeWatermark", () => {
    it("accumulates processed IDs from discovery metadata", () => {
      const source = makeSource();
      const result = Effect.runSync(
        source.computeWatermark!({
          params: {},
          previousWatermark: {
            processedIds: ["27400", "27401"],
            syncedAt: "2026-05-20T00:00:00Z",
          },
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
          },
          succeededIds: ["27431", "27432"],
        })
      );

      expect(result.processedIds).toEqual(["27400", "27401", "27431", "27432"]);
      expect(result.syncedAt).toBeDefined();
    });
  });
});
