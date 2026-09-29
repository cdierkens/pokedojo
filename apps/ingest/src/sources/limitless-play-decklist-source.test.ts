import { Effect } from "effect";
import { describe, expect, it, vi } from "vitest";

import type { BigQueryIngest } from "../bigquery/ingest.js";

import { makeLimitlessPlayDecklistSource } from "./limitless-play-decklist-source.js";

const bqIngest = {
  mergeItems: vi.fn(() => Effect.succeed({ insertedCount: 1, mergedCount: 1, updatedCount: 0 })),
} satisfies Pick<BigQueryIngest, "mergeItems">;

const LISTING_HTML = `
<table><tr data-date="2026-09-19T18:00:00.000Z" data-name="PokeMagee Weekly" data-organizer="MageeTCG Weekly" data-format="4" data-players="105" data-winner="Winner"><td><a href="/tournament/6aad6f9ce905c1db687444f5/standings">Standings</a></td></tr></table>`;
const EMPTY_LISTING_HTML = "<table></table>";
const METAGAME_HTML = `<table><tr><td></td><td>14</td><td>Dragapult</td><td>13.33%</td><td><a href="/tournament/6aad6f9ce905c1db687444f5/metagame/dragapult-ex">View</a></td></tr></table>`;
const STANDINGS_HTML = `<table><tr data-placing="1" data-name="BubbleKai" data-country="US"><td><a href="/tournament/6aad6f9ce905c1db687444f5/player/bubblekai">BubbleKai</a></td><td><a href="/tournament/6aad6f9ce905c1db687444f5/metagame/dragapult-ex">Dragapult</a></td><td><a href="/tournament/6aad6f9ce905c1db687444f5/player/bubblekai/decklist">Decklist</a></td></tr></table>`;

describe("limitless-play-decklists discover", () => {
  it("discovers online and irl tournament decklist units with metadata", async () => {
    const fetchMock = vi.fn((url: string) => {
      if (url.includes("type=online") && url.includes("page=1")) return Promise.resolve({ ok: true, text: () => Promise.resolve(LISTING_HTML) });
      if (url.includes("type=online") && url.includes("page=2")) return Promise.resolve({ ok: true, text: () => Promise.resolve(EMPTY_LISTING_HTML) });
      if (url.includes("type=irl")) return Promise.resolve({ ok: true, text: () => Promise.resolve(EMPTY_LISTING_HTML) });
      if (url.endsWith("/metagame")) return Promise.resolve({ ok: true, text: () => Promise.resolve(METAGAME_HTML) });
      if (url.endsWith("/standings")) return Promise.resolve({ ok: true, text: () => Promise.resolve(STANDINGS_HTML) });
      return Promise.resolve({ ok: false, status: 404, text: () => Promise.resolve("") });
    });
    vi.stubGlobal("fetch", fetchMock);

    const source = makeLimitlessPlayDecklistSource({ bqIngest });
    const units = await Effect.runPromise(source.discover({ lastRun: null, params: { delayMs: 0, maxPages: 2 } }));

    expect(units).toEqual([
      {
        id: "6aad6f9ce905c1db687444f5:bubblekai",
        metadata: {
          archetype: "Dragapult",
          archetype_slug: "dragapult-ex",
          country: "US",
          decklist_path: "/tournament/6aad6f9ce905c1db687444f5/player/bubblekai/decklist",
          event_tier: "online",
          organizer: "MageeTCG Weekly",
          placement: 1,
          platform: "online",
          player: "BubbleKai",
          player_count: 105,
          player_slug: "bubblekai",
          tournament_date: "2026-09-19",
          tournament_id: "6aad6f9ce905c1db687444f5",
          tournament_name: "PokeMagee Weekly",
          tournament_url: "https://play.limitlesstcg.com/tournament/6aad6f9ce905c1db687444f5",
        },
      },
    ]);

    vi.unstubAllGlobals();
  });

  it("falls back to title-cased slugs when a tournament has no metagame page", async () => {
    const fetchMock = vi.fn((url: string) => {
      if (url.includes("type=online") && url.includes("page=1")) return Promise.resolve({ ok: true, text: () => Promise.resolve(LISTING_HTML) });
      if (url.includes("type=online") || url.includes("type=irl")) return Promise.resolve({ ok: true, text: () => Promise.resolve(EMPTY_LISTING_HTML) });
      if (url.endsWith("/metagame")) return Promise.resolve({ ok: false, status: 404, text: () => Promise.resolve("") });
      if (url.endsWith("/standings")) return Promise.resolve({ ok: true, text: () => Promise.resolve(STANDINGS_HTML) });
      return Promise.resolve({ ok: false, status: 404, text: () => Promise.resolve("") });
    });
    vi.stubGlobal("fetch", fetchMock);

    const source = makeLimitlessPlayDecklistSource({ bqIngest });
    const units = await Effect.runPromise(source.discover({ lastRun: null, params: { delayMs: 0, maxPages: 2 } }));

    expect(units).toHaveLength(1);
    expect(units[0].metadata).toMatchObject({ archetype: "Dragapult Ex", archetype_slug: "dragapult-ex" });

    vi.unstubAllGlobals();
  });

  it("skips tournaments below the 100-player floor without fetching their pages", async () => {
    const smallListing = `<table><tr data-date="2026-09-19T18:00:00.000Z" data-name="Tiny Local" data-organizer="Local LGS" data-format="4" data-players="16"><td><a href="/tournament/6aad6f9ce905c1db687444f5/standings">Standings</a></td></tr></table>`;
    const fetchMock = vi.fn((url: string) => {
      if (url.includes("type=online") && url.includes("page=1")) return Promise.resolve({ ok: true, text: () => Promise.resolve(smallListing) });
      if (url.includes("type=online") || url.includes("type=irl")) return Promise.resolve({ ok: true, text: () => Promise.resolve(EMPTY_LISTING_HTML) });
      return Promise.resolve({ ok: false, status: 404, text: () => Promise.resolve("") });
    });
    vi.stubGlobal("fetch", fetchMock);

    const source = makeLimitlessPlayDecklistSource({ bqIngest });
    const units = await Effect.runPromise(source.discover({ lastRun: null, params: { delayMs: 0, maxPages: 2 } }));

    expect(units).toEqual([]);
    expect(fetchMock.mock.calls.some(([url]) => url.includes("/metagame") || url.includes("/standings"))).toBe(false);

    vi.unstubAllGlobals();
  });

  it("ingests tournaments at or above the 100-player floor", async () => {
    const twoRowListing = `<table><tr data-date="2026-09-19T18:00:00.000Z" data-name="Borderline 99" data-organizer="X" data-format="4" data-players="99"><td><a href="/tournament/99aaaaaaaaaaaaaaaaaaaaaaaa/standings">Standings</a></td></tr><tr data-date="2026-09-19T18:00:00.000Z" data-name="Qualifying 100" data-organizer="Y" data-format="4" data-players="100"><td><a href="/tournament/100aaaaaaaaaaaaaaaaaaaaaaa/standings">Standings</a></td></tr></table>`;
    const fetchMock = vi.fn((url: string) => {
      if (url.includes("type=online") && url.includes("page=1")) return Promise.resolve({ ok: true, text: () => Promise.resolve(twoRowListing) });
      if (url.includes("type=online") || url.includes("type=irl")) return Promise.resolve({ ok: true, text: () => Promise.resolve(EMPTY_LISTING_HTML) });
      if (url.endsWith("/metagame")) return Promise.resolve({ ok: true, text: () => Promise.resolve(METAGAME_HTML) });
      if (url.endsWith("/standings")) return Promise.resolve({ ok: true, text: () => Promise.resolve(STANDINGS_HTML) });
      return Promise.resolve({ ok: false, status: 404, text: () => Promise.resolve("") });
    });
    vi.stubGlobal("fetch", fetchMock);

    const source = makeLimitlessPlayDecklistSource({ bqIngest });
    const units = await Effect.runPromise(source.discover({ lastRun: null, params: { delayMs: 0, maxPages: 2 } }));

    expect(units).toHaveLength(1);
    expect(units[0].id).toBe("100aaaaaaaaaaaaaaaaaaaaaaa:bubblekai");

    vi.unstubAllGlobals();
  });

  it("writes parsed decklists with mergeItems", async () => {
    const decklistHtml = `<div class="decklist"><div class="column"><div class="cards"><div class="heading">Pokémon (60)</div><p><a href="https://limitlesstcg.com/cards/MEG/104">60 Mega Kangaskhan ex (MEG-104)</a></p></div></div></div>`;
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve({ ok: true, text: () => Promise.resolve(decklistHtml) })));
    bqIngest.mergeItems.mockClear();

    const source = makeLimitlessPlayDecklistSource({ bqIngest });
    const result = await Effect.runPromise(source.work({
      id: "6aad6f9ce905c1db687444f5:bubblekai",
      metadata: {
        archetype: "Dragapult",
        archetype_slug: "dragapult-ex",
        country: "US",
        decklist_path: "/tournament/6aad6f9ce905c1db687444f5/player/bubblekai/decklist",
        event_tier: "online",
        organizer: "MageeTCG Weekly",
        placement: 1,
        platform: "online",
        player: "BubbleKai",
        player_count: 105,
        player_slug: "bubblekai",
        tournament_date: "2026-09-19",
        tournament_id: "6aad6f9ce905c1db687444f5",
        tournament_name: "PokeMagee Weekly",
        tournament_url: "https://play.limitlesstcg.com/tournament/6aad6f9ce905c1db687444f5",
      },
    }, { runId: "run-1", source: "limitless-play-decklists" }));

    expect(result.rowsWritten).toBe(1);
    expect(bqIngest.mergeItems).toHaveBeenCalledWith([
      expect.objectContaining({
        category: "meta-analysis",
        content_type: "deck_list",
        row_id: "limitless:play:6aad6f9ce905c1db687444f5:bubblekai:run-1",
        source: "limitless",
        source_item_id: "6aad6f9ce905c1db687444f5:bubblekai",
        tags: ["dragapult-ex"],
      }),
    ], ["source_item_id", "source", "content_type"]);
    expect(bqIngest.mergeItems).toHaveBeenCalledWith([
      expect.objectContaining({
        metadata: expect.objectContaining({
          cards: [{ category: "pokemon", count: 60, name: "Mega Kangaskhan ex", number: "104", set: "MEG" }],
          source_url: "https://play.limitlesstcg.com/tournament/6aad6f9ce905c1db687444f5/player/bubblekai/decklist",
          total_cards: 60,
          variant_id: null,
          variant_name: "Dragapult",
        }),
      }),
    ], ["source_item_id", "source", "content_type"]);

    vi.unstubAllGlobals();
  });

  it("fails a partially parsed decklist instead of writing it", async () => {
    const partialHtml = `<div class="decklist"><div class="column"><div class="cards"><div class="heading">Pokémon (1)</div><p><a href="https://limitlesstcg.com/cards/MEG/104">1 Mega Kangaskhan ex (MEG-104)</a></p></div></div></div>`;
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve({ ok: true, text: () => Promise.resolve(partialHtml) })));
    bqIngest.mergeItems.mockClear();

    const source = makeLimitlessPlayDecklistSource({ bqIngest });
    const exit = await Effect.runPromiseExit(source.work({
      id: "6aad6f9ce905c1db687444f5:bubblekai",
      metadata: { decklist_path: "/tournament/6aad6f9ce905c1db687444f5/player/bubblekai/decklist" },
    }, { runId: "run-1", source: "limitless-play-decklists" }));

    expect(exit._tag).toBe("Failure");
    expect(String(exit)).toContain("expected 60 cards, parsed 1");
    expect(bqIngest.mergeItems).not.toHaveBeenCalled();

    vi.unstubAllGlobals();
  });

  it("keeps completed tournament IDs from the last 35 days", async () => {
    const source = makeLimitlessPlayDecklistSource({ bqIngest });
    const result = await Effect.runPromise(source.computeWatermark!({
      params: {},
      run: {
        completedAt: new Date("2026-09-20T00:00:00Z"),
        errors: [],
        id: "run-1",
        itemsFailed: 0,
        itemsProcessed: 1,
        metadata: {},
        source: "limitless-play-decklists",
        startedAt: new Date("2026-09-20T00:00:00Z"),
        status: "completed",
        watermark: {
          completedTournamentIds: [
            { date: "2026-09-19", id: "recent" },
            { date: "2026-07-01", id: "old" },
          ],
        },
      },
      succeededIds: ["6aad6f9ce905c1db687444f5:bubblekai"],
    }));

    expect(result.completedTournamentIds).toEqual([
      { date: "2026-09-19", id: "recent" },
      { date: "2026-09-20", id: "6aad6f9ce905c1db687444f5" },
    ]);
  });

  it("does not mark a tournament complete while any of its discovered lists failed", async () => {
    const source = makeLimitlessPlayDecklistSource({ bqIngest });
    const result = await Effect.runPromise(source.computeWatermark!({
      params: {},
      run: {
        completedAt: new Date("2026-09-20T00:00:00Z"),
        errors: ["Empty decklist aaa:p2"],
        id: "run-2",
        itemsFailed: 1,
        itemsProcessed: 3,
        metadata: { discoveredIds: ["aaa:p1", "aaa:p2", "bbb:p1"] },
        source: "limitless-play-decklists",
        startedAt: new Date("2026-09-20T00:00:00Z"),
        status: "completed_with_errors",
        watermark: {},
      },
      succeededIds: ["aaa:p1", "bbb:p1"],
    }));

    expect(result.completedTournamentIds).toEqual([{ date: "2026-09-20", id: "bbb" }]);
  });
});
