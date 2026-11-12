import { Effect, Either } from "effect";
import { afterEach, describe, expect, it, vi } from "vitest";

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
    <tr>
      <td><a href="/decks/other?format=standard&amp;rotation=2026&amp;set=DLR">Other</a></td>
      <td><a href="/decks/other/matchups?format=standard&amp;rotation=2026&amp;set=DLR">Matchups</a></td>
    </tr>
    <tr>
      <td><a href="/decks/trailing-slash-archetype">Trailing</a></td>
      <td><a href="/decks/trailing-slash-archetype/matchups/">Matchups</a></td>
    </tr>
    <tr>
      <td><a href="https://play.limitlesstcg.com/decks/absolute-archetype?format=standard">Absolute</a></td>
      <td><a href="https://play.limitlesstcg.com/decks/absolute-archetype/matchups?format=standard">Matchups</a></td>
    </tr>
    <tr>
      <td><a href="/decks/bare-deck">Bare</a></td>
      <td><a href="/decks/bare-deck">No matchup link</a></td>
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

function expectDiscoverError(result: Either.Either<unknown, { readonly message: string }>, fragment: string) {
  expect(result._tag).toBe("Left");
  if (result._tag === "Left") {
    expect(result.left.message).toContain(fragment);
  }
}

describe("limitless-matchups source", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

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
      expect.objectContaining({
        headers: expect.objectContaining({ "User-Agent": expect.any(String) }),
        signal: expect.any(AbortSignal),
      }),
    );
    // Duplicates collapse, the "other" catch-all bucket is excluded, trailing
    // slashes and absolute same-origin hrefs still parse, and a bare
    // /decks/<slug> link (no /matchups) is ignored.
    expect(units).toEqual([
      { id: "grimmsnarl-froslass", metadata: { archetype: "grimmsnarl-froslass" } },
      { id: "dragapult-dusknoir", metadata: { archetype: "dragapult-dusknoir" } },
      { id: "trailing-slash-archetype", metadata: { archetype: "trailing-slash-archetype" } },
      { id: "absolute-archetype", metadata: { archetype: "absolute-archetype" } },
    ]);
    expect(source.getDiscoveryMetadata?.()).toEqual({
      discoveredSlugs: ["grimmsnarl-froslass", "dragapult-dusknoir", "trailing-slash-archetype", "absolute-archetype"],
    });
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
  });

  it("fails when params.archetypes is supplied but empty", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const source = makeLimitlessMatchupSource({ bqIngest: makeMockBqIngest() });

    const result = await Effect.runPromise(Effect.either(source.discover({
      lastRun: null,
      params: { archetypes: [] },
    })));

    expectDiscoverError(result, "params.archetypes");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("fails when params.archetypes is not an array", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const source = makeLimitlessMatchupSource({ bqIngest: makeMockBqIngest() });

    const result = await Effect.runPromise(Effect.either(source.discover({
      lastRun: null,
      params: { archetypes: "dragapult-dusknoir" },
    })));

    expectDiscoverError(result, "params.archetypes");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("fails when a configured archetype is not a valid slug", async () => {
    const source = makeLimitlessMatchupSource({ bqIngest: makeMockBqIngest() });

    const result = await Effect.runPromise(Effect.either(source.discover({
      lastRun: null,
      params: { archetypes: ["../../decks"] },
    })));

    expectDiscoverError(result, "invalid archetype slug");
  });

  it("fails when the deck index request is not ok", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 503 }));
    const source = makeLimitlessMatchupSource({ bqIngest: makeMockBqIngest() });

    const result = await Effect.runPromise(Effect.either(source.discover({ lastRun: null, params: {} })));

    expectDiscoverError(result, "503");
  });

  it("fails when the deck index body cannot be read", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      text: () => Promise.reject(new Error("socket hang up")),
    }));
    const source = makeLimitlessMatchupSource({ bqIngest: makeMockBqIngest() });

    const result = await Effect.runPromise(Effect.either(source.discover({ lastRun: null, params: {} })));

    expectDiscoverError(result, "socket hang up");
  });

  it("fails when the deck index lists no archetypes", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, text: () => Promise.resolve("<html><body>empty</body></html>") }));
    const source = makeLimitlessMatchupSource({ bqIngest: makeMockBqIngest() });

    const result = await Effect.runPromise(Effect.either(source.discover({ lastRun: null, params: {} })));

    expectDiscoverError(result, "no archetypes");
  });

  it("fails when the deck index lists an implausible number of archetypes", async () => {
    const rows = Array.from({ length: 251 }, (_, index) =>
      `<tr><td><a href="/decks/deck-${index}/matchups">Deck ${index}</a></td></tr>`).join("");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      text: () => Promise.resolve(`<html><body><table>${rows}</table></body></html>`),
    }));
    const source = makeLimitlessMatchupSource({ bqIngest: makeMockBqIngest() });

    const result = await Effect.runPromise(Effect.either(source.discover({ lastRun: null, params: {} })));

    expectDiscoverError(result, "page shape likely changed");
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
  });

  it("skips an archetype whose page disappeared instead of failing the run", async () => {
    const bqIngest = makeMockBqIngest();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 404 }));
    const source = makeLimitlessMatchupSource({ bqIngest });

    const result = await Effect.runPromise(source.work(
      { id: "retired-archetype", metadata: { archetype: "retired-archetype" } },
      { runId: "run-123", source: "limitless-matchups" },
    ));

    expect(result.rowsWritten).toBe(0);
    expect(bqIngest.appendItems).not.toHaveBeenCalled();
  });
});
