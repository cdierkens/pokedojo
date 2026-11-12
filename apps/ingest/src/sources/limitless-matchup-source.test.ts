import { Effect } from "effect";
import { describe, expect, it, vi } from "vitest";

import { makeLimitlessMatchupSource } from "./limitless-matchup-source.js";

function makeMockBqIngest() {
  return {
    appendItems: vi.fn().mockReturnValue(Effect.succeed({ appendedCount: 1, collapsedCount: 0 })),
  };
}

const DECK_INDEX_HTML = `
<html><body>
  <table>
    <tr>
      <td><a href="/decks/grimmsnarl-froslass?format=standard&amp;rotation=2026&amp;set=DLR">Grimmsnarl</a></td>
      <td><a href="/decks/grimmsnarl-froslass/matchups?format=standard&amp;rotation=2026&amp;set=DLR">Matchups</a></td>
    </tr>
    <tr>
      <td><a href="/decks/dragapult-dusknoir?format=standard&amp;rotation=2026&amp;set=DLR">Dragapult</a></td>
      <td><a href="/decks/dragapult-dusknoir/matchups?format=standard&amp;rotation=2026&amp;set=DLR">Matchups</a></td>
    </tr>
    <tr>
      <td><a href="/decks/dragapult-dusknoir?format=standard&amp;rotation=2026&amp;set=DLR">Dragapult</a></td>
      <td><a href="/decks/dragapult-dusknoir/matchups?format=standard&amp;rotation=2026&amp;set=DLR">Matchups</a></td>
    </tr>
  </table>
</body></html>`;

const MATCHUPS_HTML = `
<html><body>
  <h1>Dragapult Dusknoir Matchups</h1>
  <table>
    <thead><tr><th></th><th>Deck</th><th>Matches</th><th>Score</th><th>Win Rate</th></tr></thead>
    <tbody>
      <tr data-name="Mega Excadrill" data-matches="99" data-winrate="49.49">
        <td><img alt="Mega Excadrill" /></td>
        <td><a href="/decks/mega-excadrill-ex/matchups">Mega Excadrill</a></td>
        <td>99</td>
        <td class="nowrap">49 - 50 - 0</td>
        <td>49.49%</td>
      </tr>
      <tr data-name="Raging Bolt" data-matches="1,204" data-winrate="52">
        <td><img alt="Raging Bolt" /></td>
        <td><a href="/decks/raging-bolt-ex/matchups">Raging Bolt</a></td>
        <td>1,204</td>
        <td class="nowrap">626 - 578 - 0</td>
        <td>52%</td>
      </tr>
    </tbody>
  </table>
</body></html>`;

describe("limitless-matchups source", () => {
  it("has the expected source name", () => {
    const source = makeLimitlessMatchupSource({ bqIngest: makeMockBqIngest() });
    expect(source.name).toBe("limitless-matchups");
  });

  it("discovers one unit per configured archetype", async () => {
    const source = makeLimitlessMatchupSource({ bqIngest: makeMockBqIngest() });
    const units = await Effect.runPromise(source.discover({
      lastRun: null,
      params: { archetypes: ["dragapult-dusknoir", "raging-bolt"] },
    }));

    expect(units).toEqual([
      { id: "dragapult-dusknoir", metadata: { archetype: "dragapult-dusknoir" } },
      { id: "raging-bolt", metadata: { archetype: "raging-bolt" } },
    ]);
  });

  it("auto-discovers archetype slugs from the Limitless deck index", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, text: () => Promise.resolve(DECK_INDEX_HTML) });
    vi.stubGlobal("fetch", fetchMock);
    const source = makeLimitlessMatchupSource({ bqIngest: makeMockBqIngest() });

    const units = await Effect.runPromise(source.discover({ lastRun: null, params: {} }));

    expect(fetchMock).toHaveBeenCalledWith(
      "https://play.limitlesstcg.com/decks",
      expect.objectContaining({ headers: expect.objectContaining({ "User-Agent": expect.any(String) }) }),
    );
    expect(units).toEqual([
      { id: "grimmsnarl-froslass", metadata: { archetype: "grimmsnarl-froslass" } },
      { id: "dragapult-dusknoir", metadata: { archetype: "dragapult-dusknoir" } },
    ]);
    vi.unstubAllGlobals();
  });

  it("uses params.archetypes without fetching the index", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const source = makeLimitlessMatchupSource({ bqIngest: makeMockBqIngest() });

    const units = await Effect.runPromise(source.discover({
      lastRun: null,
      params: { archetypes: ["raging-bolt"] },
    }));

    expect(fetchMock).not.toHaveBeenCalled();
    expect(units).toEqual([{ id: "raging-bolt", metadata: { archetype: "raging-bolt" } }]);
    vi.unstubAllGlobals();
  });

  it("fails when params.archetypes is supplied but empty", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const source = makeLimitlessMatchupSource({ bqIngest: makeMockBqIngest() });

    const result = await Effect.runPromise(Effect.either(source.discover({
      lastRun: null,
      params: { archetypes: [] },
    })));

    expect(result._tag).toBe("Left");
    if (result._tag === "Left") {
      expect(result.left._tag).toBe("DiscoverError");
      expect(result.left.message).toContain("params.archetypes");
    }
    expect(fetchMock).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("fails when the deck index request is not ok", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 503 }));
    const source = makeLimitlessMatchupSource({ bqIngest: makeMockBqIngest() });

    const result = await Effect.runPromise(Effect.either(source.discover({ lastRun: null, params: {} })));

    expect(result._tag).toBe("Left");
    if (result._tag === "Left") {
      expect(result.left._tag).toBe("DiscoverError");
      expect(result.left.message).toContain("503");
    }
    vi.unstubAllGlobals();
  });

  it("fails when the deck index lists no archetypes", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, text: () => Promise.resolve("<html><body>empty</body></html>") }));
    const source = makeLimitlessMatchupSource({ bqIngest: makeMockBqIngest() });

    const result = await Effect.runPromise(Effect.either(source.discover({ lastRun: null, params: {} })));

    expect(result._tag).toBe("Left");
    if (result._tag === "Left") {
      expect(result.left._tag).toBe("DiscoverError");
      expect(result.left.message).toContain("no archetypes");
    }
    vi.unstubAllGlobals();
  });

  it("work parses matchup table rows and writes one BQ raw item", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, text: () => Promise.resolve(MATCHUPS_HTML) }));
    const bqIngest = makeMockBqIngest();
    const source = makeLimitlessMatchupSource({ bqIngest });

    const result = await Effect.runPromise(source.work(
      { id: "dragapult-dusknoir", metadata: { archetype: "dragapult-dusknoir" } },
      { runId: "run-123", source: "limitless-matchups" },
    ));

    expect(result.rowsWritten).toBe(1);
    expect(bqIngest.appendItems).toHaveBeenCalledTimes(1);
    const row = bqIngest.appendItems.mock.calls[0][0][0];
    expect(row).toMatchObject({
      category: "meta-analysis",
      content_type: "matchup_baseline",
      row_id: "limitless:matchups:dragapult-dusknoir",
      source: "limitless",
      source_item_id: "matchups:dragapult-dusknoir",
      title: "Matchups for dragapult-dusknoir",
    });
    expect(row.metadata).toEqual({
      archetype: "dragapult-dusknoir",
      format_window: "",
      matchups: [
        { match_count: 99, opponent_archetype: "mega-excadrill-ex", opponent_name: "Mega Excadrill", win_pct: 49.49 },
        { match_count: 1204, opponent_archetype: "raging-bolt-ex", opponent_name: "Raging Bolt", win_pct: 52 },
      ],
      source_url: "https://play.limitlesstcg.com/decks/dragapult-dusknoir/matchups",
    });
    vi.unstubAllGlobals();
  });
});
