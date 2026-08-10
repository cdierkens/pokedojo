import { Effect } from "effect";
import { describe, expect, it, vi } from "vitest";

import { makeLimitlessMatchupSource } from "./limitless-matchup-source.js";

function makeMockBqIngest() {
  return {
    loadItems: vi.fn().mockReturnValue(Effect.succeed({ insertedCount: 1, skippedCount: 0 })),
    mergeItems: vi.fn().mockReturnValue(Effect.succeed({ insertedCount: 1, mergedCount: 1, updatedCount: 0 })),
  };
}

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

  it("work parses matchup table rows and writes one BQ raw item", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, text: () => Promise.resolve(MATCHUPS_HTML) }));
    const bqIngest = makeMockBqIngest();
    const source = makeLimitlessMatchupSource({ bqIngest });

    const result = await Effect.runPromise(source.work(
      { id: "dragapult-dusknoir", metadata: { archetype: "dragapult-dusknoir" } },
      { runId: "run-123", source: "limitless-matchups" },
    ));

    expect(result.rowsWritten).toBe(1);
    expect(bqIngest.loadItems).toHaveBeenCalledTimes(1);
    const row = bqIngest.loadItems.mock.calls[0][0][0];
    expect(row).toMatchObject({
      category: "meta-analysis",
      content_type: "matchup_baseline",
      row_id: "limitless:matchups:dragapult-dusknoir:run-123",
      source: "limitless",
      source_item_id: "matchups:dragapult-dusknoir",
      title: "Matchups for dragapult-dusknoir",
    });
    expect(row.metadata).toEqual({
      archetype: "dragapult-dusknoir",
      format_window: "TEF-POR",
      matchups: [
        { match_count: 99, opponent_archetype: "mega-excadrill-ex", opponent_name: "Mega Excadrill", win_pct: 49.49 },
        { match_count: 1204, opponent_archetype: "raging-bolt-ex", opponent_name: "Raging Bolt", win_pct: 52 },
      ],
      source_url: "https://play.limitlesstcg.com/decks/dragapult-dusknoir/matchups",
    });
    vi.unstubAllGlobals();
  });
});
