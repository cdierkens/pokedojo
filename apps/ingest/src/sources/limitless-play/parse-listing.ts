import * as cheerio from "cheerio";

export interface CompletedTournamentListing {
  readonly date: string;
  readonly hexId: string;
  readonly name: string;
  readonly organizer: string;
  readonly playerCount: number;
  readonly standingsPath: string;
}

export interface CompletedTournamentsUrlParams {
  readonly page: number;
  readonly type: "irl" | "online";
}

export const PLAY_BASE = "https://play.limitlesstcg.com";

export function buildCompletedTournamentsUrl(params: CompletedTournamentsUrlParams): string {
  const search = new URLSearchParams();
  search.set("game", "PTCG");
  search.set("format", "STANDARD");
  search.set("type", params.type);
  search.set("time", "4weeks");
  search.set("show", "100");
  search.set("page", String(params.page));
  return `${PLAY_BASE}/tournaments/completed?${search.toString()}`;
}

export function parseCompletedTournamentListing(html: string): CompletedTournamentListing[] {
  const $ = cheerio.load(html);
  const rows: CompletedTournamentListing[] = [];

  $("tr[data-date][data-name]").each((_, row) => {
    const $row = $(row);
    const standingsPath = $row.find('a[href*="/standings"]').attr("href") ?? "";
    const match = /^\/tournament\/([a-f0-9]+)\/standings$/.exec(standingsPath);
    if (match === null) return;

    const rawDate = $row.attr("data-date") ?? "";
    const playerCount = Number.parseInt($row.attr("data-players") ?? "", 10);

    rows.push({
      date: rawDate.slice(0, 10),
      hexId: match[1],
      name: $row.attr("data-name") ?? "",
      organizer: $row.attr("data-organizer") ?? "",
      playerCount: Number.isNaN(playerCount) ? 0 : playerCount,
      standingsPath,
    });
  });

  return rows;
}
