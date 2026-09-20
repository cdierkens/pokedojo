import { describe, expect, it } from "vitest";

import { parseMetagameNames, parseStandings } from "./parse-standings.js";

const METAGAME_HTML = `
<table>
  <tr><td></td><td>14</td><td>Dragapult</td><td>13.33%</td><td><a href="/tournament/abc/metagame/dragapult-ex">View</a></td></tr>
  <tr><td></td><td>2</td><td>Other</td><td>1.90%</td><td><a href="/tournament/abc/metagame/other">View</a></td></tr>
</table>`;

const STANDINGS_HTML = `
<table>
  <tr data-placing="1" data-name="BubbleKai" data-country="US">
    <td><a href="/tournament/abc/player/bubblekai">BubbleKai</a></td>
    <td><a href="/tournament/abc/metagame/dragapult-ex">Dragapult</a></td>
    <td><a href="/tournament/abc/player/bubblekai/decklist">Decklist</a></td>
  </tr>
  <tr data-placing="2" data-name="No List" data-country="CA">
    <td><a href="/tournament/abc/player/no-list">No List</a></td>
    <td><a href="/tournament/abc/metagame/dragapult-ex">Dragapult</a></td>
  </tr>
</table>`;

describe("parseMetagameNames", () => {
  it("maps metagame slug to row display name and skips other", () => {
    expect(parseMetagameNames(METAGAME_HTML)).toEqual(new Map([["dragapult-ex", "Dragapult"]]));
  });
});

describe("parseStandings", () => {
  it("extracts standings rows with decklist links", () => {
    expect(parseStandings(STANDINGS_HTML)).toEqual([
      {
        archetypeSlug: "dragapult-ex",
        country: "US",
        decklistPath: "/tournament/abc/player/bubblekai/decklist",
        placing: 1,
        player: "BubbleKai",
        playerSlug: "bubblekai",
      },
    ]);
  });
});
