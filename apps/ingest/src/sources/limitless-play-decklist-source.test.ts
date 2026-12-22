import { Effect } from "effect";
import { describe, expect, it, vi } from "vitest";

import type { BigQueryIngest } from "../bigquery/ingest.js";

import { makeLimitlessPlayDecklistSource } from "./limitless-play-decklist-source.js";
import { parseStandings } from "./limitless-play/parse-standings.js";

const bqIngest = {
  appendItems: vi.fn(() => Effect.succeed({ appendedCount: 1, collapsedCount: 0 })),
} satisfies Pick<BigQueryIngest, "appendItems">;

const LISTING_HTML = `
<table><tr data-date="2026-09-19T18:00:00.000Z" data-name="PokeMagee Weekly" data-organizer="MageeTCG Weekly" data-format="4" data-players="105" data-winner="Winner"><td><a href="/tournament/6aad6f9ce905c1db687444f5/standings">Standings</a></td></tr></table>`;
const EMPTY_LISTING_HTML = "<table></table>";
const METAGAME_HTML = `<table><tr><td></td><td>14</td><td>Dragapult</td><td>13.33%</td><td><a href="/tournament/6aad6f9ce905c1db687444f5/metagame/dragapult-ex">View</a></td></tr></table>`;
const STANDINGS_HTML = `<table><tr data-placing="1" data-name="BubbleKai" data-country="US"><td><a href="/tournament/6aad6f9ce905c1db687444f5/player/bubblekai">BubbleKai</a></td><td><a href="/tournament/6aad6f9ce905c1db687444f5/metagame/dragapult-ex">Dragapult</a></td><td><a href="/tournament/6aad6f9ce905c1db687444f5/player/bubblekai/decklist">Decklist</a></td></tr></table>`;

const TWO_PLAYER_STANDINGS = `<table>
  <tr data-placing="1" data-name="BubbleKai" data-country="US"><td><a href="/tournament/6aad6f9ce905c1db687444f5/player/bubblekai">BubbleKai</a></td><td><a href="/tournament/6aad6f9ce905c1db687444f5/metagame/dragapult-ex">Dragapult</a></td><td><a href="/tournament/6aad6f9ce905c1db687444f5/player/bubblekai/decklist">Decklist</a></td></tr>
  <tr data-placing="2" data-name="SecondPlayer" data-country="JP"><td><a href="/tournament/6aad6f9ce905c1db687444f5/player/second">SecondPlayer</a></td><td><a href="/tournament/6aad6f9ce905c1db687444f5/metagame/dragapult-ex">Dragapult</a></td><td><a href="/tournament/6aad6f9ce905c1db687444f5/player/second/decklist">Decklist</a></td></tr>
</table>`;

const GOOD_DECKLIST_HTML = `<div class="decklist"><div class="column"><div class="cards"><div class="heading">Pokémon (60)</div><p><a href="https://limitlesstcg.com/cards/MEG/104">60 Mega Kangaskhan ex (MEG-104)</a></p></div></div></div>`;

function tournamentUnit(standings: string) {
  return {
    id: "6aad6f9ce905c1db687444f5",
    metadata: {
      date: "2026-09-19",
      event_tier: "online",
      hex_id: "6aad6f9ce905c1db687444f5",
      name: "PokeMagee Weekly",
      organizer: "MageeTCG Weekly",
      player_count: 105,
      players: parseStandings(standings).map((row) => ({
        archetype: "Dragapult",
        archetype_slug: row.archetypeSlug,
        country: row.country,
        decklist_path: row.decklistPath,
        placing: row.placing,
        player: row.player,
        player_slug: row.playerSlug,
      })),
    },
  };
}

describe("limitless-play-decklists", () => {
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

    // ONE unit per tournament, carrying every decklist. Emitting one unit per
    // decklist meant one write per row.
    expect(units).toEqual([
      {
        id: "6aad6f9ce905c1db687444f5",
        metadata: {
          date: "2026-09-19",
          event_tier: "online",
          hex_id: "6aad6f9ce905c1db687444f5",
          name: "PokeMagee Weekly",
          organizer: "MageeTCG Weekly",
          player_count: 105,
          players: [
            {
              archetype: "Dragapult",
              archetype_slug: "dragapult-ex",
              country: "US",
              decklist_path: "/tournament/6aad6f9ce905c1db687444f5/player/bubblekai/decklist",
              placing: 1,
              player: "BubbleKai",
              player_slug: "bubblekai",
            },
          ],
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
    expect(units[0].metadata).toMatchObject({
      players: [expect.objectContaining({ archetype: "Dragapult Ex", archetype_slug: "dragapult-ex" })],
    });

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
    expect(units[0].id).toBe("100aaaaaaaaaaaaaaaaaaaaaaa");

    vi.unstubAllGlobals();
  });

  it("writes a whole tournament in ONE batched appendItems call", async () => {
    const twoDecklists = `<table>
      <tr data-placing="1" data-name="BubbleKai" data-country="US"><td><a href="/tournament/6aad6f9ce905c1db687444f5/player/bubblekai">BubbleKai</a></td><td><a href="/tournament/6aad6f9ce905c1db687444f5/metagame/dragapult-ex">Dragapult</a></td><td><a href="/tournament/6aad6f9ce905c1db687444f5/player/bubblekai/decklist">Decklist</a></td></tr>
      <tr data-placing="2" data-name="SecondPlayer" data-country="JP"><td><a href="/tournament/6aad6f9ce905c1db687444f5/player/second">SecondPlayer</a></td><td><a href="/tournament/6aad6f9ce905c1db687444f5/metagame/dragapult-ex">Dragapult</a></td><td><a href="/tournament/6aad6f9ce905c1db687444f5/player/second/decklist">Decklist</a></td></tr>
    </table>`;
    const decklistHtml = `<div class="decklist"><div class="column"><div class="cards"><div class="heading">Pokémon (60)</div><p><a href="https://limitlesstcg.com/cards/MEG/104">60 Mega Kangaskhan ex (MEG-104)</a></p></div></div></div>`;
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve({ ok: true, text: () => Promise.resolve(decklistHtml) })));
    bqIngest.appendItems.mockClear();

    const source = makeLimitlessPlayDecklistSource({ bqIngest });
    const result = await Effect.runPromise(source.work(tournamentUnit(twoDecklists), {
      runId: "run-1",
      source: "limitless-play-decklists",
    }));

    expect(result.rowsWritten).toBe(2);
    // One call, two rows — not two calls.
    expect(bqIngest.appendItems).toHaveBeenCalledTimes(1);
    expect(bqIngest.appendItems).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          category: "meta-analysis",
          content_type: "deck_list",
          // row_id must NOT embed runId, or de-duplication never engages (ADR 0010).
          row_id: "limitless:play:6aad6f9ce905c1db687444f5:bubblekai",
          source: "limitless",
          source_item_id: "6aad6f9ce905c1db687444f5:bubblekai",
          tags: ["dragapult-ex"],
        }),
        expect.objectContaining({
          row_id: "limitless:play:6aad6f9ce905c1db687444f5:second",
          source_item_id: "6aad6f9ce905c1db687444f5:second",
        }),
      ],
    );
    // Both rows travel in the single call; each keeps its own parsed cards.
    expect(bqIngest.appendItems).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          metadata: expect.objectContaining({
            cards: [{ category: "pokemon", count: 60, name: "Mega Kangaskhan ex", number: "104", set: "MEG" }],
            source_url: "https://play.limitlesstcg.com/tournament/6aad6f9ce905c1db687444f5/player/bubblekai/decklist",
            total_cards: 60,
            variant_id: null,
            variant_name: "Dragapult",
          }),
        }),
        expect.objectContaining({
          metadata: expect.objectContaining({
            placement: 2,
            source_url: "https://play.limitlesstcg.com/tournament/6aad6f9ce905c1db687444f5/player/second/decklist",
          }),
        }),
      ],
    );

    vi.unstubAllGlobals();
  });

  it("skips a malformed decklist without discarding the rest of the tournament", async () => {
    // One bad list must not discard the hundreds of good lists batched with it.
    const decklistHtml = (url: string) =>
      url.includes("/second/")
        ? `<div class="decklist"><div class="column"><div class="cards"><div class="heading">Pokémon (1)</div><p><a href="https://limitlesstcg.com/cards/MEG/104">1 Mega Kangaskhan ex (MEG-104)</a></p></div></div></div>`
        : `<div class="decklist"><div class="column"><div class="cards"><div class="heading">Pokémon (60)</div><p><a href="https://limitlesstcg.com/cards/MEG/104">60 Mega Kangaskhan ex (MEG-104)</a></p></div></div></div>`;
    vi.stubGlobal("fetch", vi.fn((url: string) => Promise.resolve({ ok: true, text: () => Promise.resolve(decklistHtml(url)) })));
    bqIngest.appendItems.mockClear();

    const source = makeLimitlessPlayDecklistSource({ bqIngest });
    const result = await Effect.runPromise(source.work(tournamentUnit(TWO_PLAYER_STANDINGS), {
      runId: "run-1",
      source: "limitless-play-decklists",
    }));

    expect(result.rowsWritten).toBe(1);
    expect(bqIngest.appendItems).toHaveBeenCalledWith(
      [expect.objectContaining({ source_item_id: "6aad6f9ce905c1db687444f5:bubblekai" })],
    );

    vi.unstubAllGlobals();
  });

  it("fails the tournament unit when a decklist fetch fails, after merging what succeeded", async () => {
    vi.stubGlobal("fetch", vi.fn((url: string) =>
      url.includes("/second/")
        ? Promise.resolve({ ok: false, status: 500, text: () => Promise.resolve("") })
        : Promise.resolve({ ok: true, text: () => Promise.resolve(GOOD_DECKLIST_HTML) }),
    ));
    bqIngest.appendItems.mockClear();

    const source = makeLimitlessPlayDecklistSource({ bqIngest });
    const exit = await Effect.runPromiseExit(source.work(tournamentUnit(TWO_PLAYER_STANDINGS), {
      runId: "run-1",
      source: "limitless-play-decklists",
    }));

    expect(exit._tag).toBe("Failure");
    // Already-fetched rows are appended; reads keep the newest version, so the retry is safe.
    expect(bqIngest.appendItems).toHaveBeenCalledTimes(1);

    vi.unstubAllGlobals();
  });

  it("keeps completed tournament IDs from the last 35 days", async () => {
    const source = makeLimitlessPlayDecklistSource({ bqIngest });
    const result = await Effect.runPromise(source.computeWatermark!({
      params: {},
      previousWatermark: {
        completedTournamentIds: [
          { date: "2026-09-19", id: "recent" },
          { date: "2026-07-01", id: "old" },
        ],
      },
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
      previousWatermark: {},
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
      },
      succeededIds: ["aaa:p1", "bbb:p1"],
    }));

    expect(result.completedTournamentIds).toEqual([{ date: "2026-09-20", id: "bbb" }]);
  });

  it("accumulates completed tournament IDs across consecutive runs", async () => {
    const source = makeLimitlessPlayDecklistSource({ bqIngest });
    const first = await Effect.runPromise(source.computeWatermark!({
      params: {},
      previousWatermark: undefined,
      run: {
        completedAt: new Date("2026-09-19T00:00:00Z"),
        errors: [],
        id: "run-1",
        itemsFailed: 0,
        itemsProcessed: 1,
        metadata: { discoveredIds: ["aaa:p1"] },
        source: "limitless-play-decklists",
        startedAt: new Date("2026-09-19T00:00:00Z"),
        status: "completed",
      },
      succeededIds: ["aaa:p1"],
    }));

    const second = await Effect.runPromise(source.computeWatermark!({
      params: {},
      previousWatermark: first,
      run: {
        completedAt: new Date("2026-09-20T00:00:00Z"),
        errors: [],
        id: "run-2",
        itemsFailed: 0,
        itemsProcessed: 1,
        metadata: { discoveredIds: ["bbb:p1"] },
        source: "limitless-play-decklists",
        startedAt: new Date("2026-09-20T00:00:00Z"),
        status: "completed",
      },
      succeededIds: ["bbb:p1"],
    }));

    expect(second.completedTournamentIds).toEqual([
      { date: "2026-09-19", id: "aaa" },
      { date: "2026-09-20", id: "bbb" },
    ]);
  });

  describe("discovery de-duplication", () => {
    it("collapses a player slug listed twice on one standings page", async () => {
      // The same player slug can appear on more than one standings row. After
      // tournament-level batching those duplicates live inside a unit's players
      // array, so dedupeUnits (keyed on unit.id) does not cover them.
      const duplicated = `<table>
        <tr data-placing="1" data-name="BubbleKai" data-country="US"><td><a href="/tournament/6aad6f9ce905c1db687444f5/player/bubblekai">BubbleKai</a></td><td><a href="/tournament/6aad6f9ce905c1db687444f5/metagame/dragapult-ex">Dragapult</a></td><td><a href="/tournament/6aad6f9ce905c1db687444f5/player/bubblekai/decklist">Decklist</a></td></tr>
        <tr data-placing="5" data-name="BubbleKai" data-country="US"><td><a href="/tournament/6aad6f9ce905c1db687444f5/player/bubblekai">BubbleKai</a></td><td><a href="/tournament/6aad6f9ce905c1db687444f5/metagame/dragapult-ex">Dragapult</a></td><td><a href="/tournament/6aad6f9ce905c1db687444f5/player/bubblekai/decklist">Decklist</a></td></tr>
      </table>`;

      const fetchMock = vi.fn((url: string) => {
        if (url.includes("type=online") && url.includes("page=1")) return Promise.resolve({ ok: true, text: () => Promise.resolve(LISTING_HTML) });
        if (url.includes("type=online") || url.includes("type=irl")) return Promise.resolve({ ok: true, text: () => Promise.resolve(EMPTY_LISTING_HTML) });
        if (url.endsWith("/metagame")) return Promise.resolve({ ok: true, text: () => Promise.resolve(METAGAME_HTML) });
        if (url.endsWith("/standings")) return Promise.resolve({ ok: true, text: () => Promise.resolve(duplicated) });
        return Promise.resolve({ ok: false, status: 404, text: () => Promise.resolve("") });
      });
      vi.stubGlobal("fetch", fetchMock);

      const source = makeLimitlessPlayDecklistSource({ bqIngest });
      const units = await Effect.runPromise(source.discover({ lastRun: null, params: { delayMs: 0, maxPages: 2 } }));

      const metadata = units[0]?.metadata ?? {};
      const players = Array.isArray(metadata.players) ? metadata.players : [];
      const slugs = players.map((pl) => {
        if (pl == null || typeof pl !== "object") return "";
        const record: Record<string, unknown> = { ...pl };
        return typeof record.player_slug === "string" ? record.player_slug : "";
      });
      // Two standings rows for one player collapse to a single entry, so the
      // batched append is never handed duplicate identities.
      expect(slugs).toEqual(["bubblekai"]);

      vi.unstubAllGlobals();
    });
  });
});
