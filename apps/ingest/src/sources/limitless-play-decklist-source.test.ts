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
});
