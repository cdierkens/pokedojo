import { describe, expect, it } from "vitest";

import { buildCompletedTournamentsUrl, parseCompletedTournamentListing } from "./parse-listing.js";

const LISTING_HTML = `
<table>
  <tr data-date="2026-09-19T18:00:00.000Z" data-name="PokeMagee Weekly - 30th Celebration" data-organizer="MageeTCG Weekly" data-format="4" data-players="105" data-winner="Winner">
    <td><a href="/tournament/6aad6f9ce905c1db687444f5/standings">Standings</a></td>
  </tr>
  <tr data-date="2026-09-18T18:00:00.000Z" data-name="No link" data-organizer="MageeTCG Weekly" data-format="4" data-players="80" data-winner="Winner">
    <td>No standings</td>
  </tr>
</table>`;

describe("parseCompletedTournamentListing", () => {
  it("extracts completed Standard tournament rows", () => {
    expect(parseCompletedTournamentListing(LISTING_HTML)).toEqual([
      {
        date: "2026-09-19",
        hexId: "6aad6f9ce905c1db687444f5",
        name: "PokeMagee Weekly - 30th Celebration",
        organizer: "MageeTCG Weekly",
        playerCount: 105,
        standingsPath: "/tournament/6aad6f9ce905c1db687444f5/standings",
      },
    ]);
  });
});

describe("buildCompletedTournamentsUrl", () => {
  it("builds the listing URL with fixed filters", () => {
    expect(buildCompletedTournamentsUrl({ page: 2, type: "online" })).toBe(
      "https://play.limitlesstcg.com/tournaments/completed?game=PTCG&format=STANDARD&type=online&time=4weeks&show=100&page=2",
    );
  });
});
