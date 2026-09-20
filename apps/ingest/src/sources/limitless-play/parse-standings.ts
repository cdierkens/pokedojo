import * as cheerio from "cheerio";

export interface StandingDecklistRow {
  readonly archetypeSlug: string;
  readonly country: string;
  readonly decklistPath: string;
  readonly placing: number;
  readonly player: string;
  readonly playerSlug: string;
}

export function parseMetagameNames(html: string): Map<string, string> {
  const $ = cheerio.load(html);
  const names = new Map<string, string>();

  $('a[href*="/metagame/"]').each((_, link) => {
    const href = $(link).attr("href") ?? "";
    const match = /\/metagame\/([^/?#]+)/.exec(href);
    const slug = match?.[1] ?? "";
    if (slug === "" || slug === "other") return;

    const row = $(link).closest("tr");
    const displayName = row.find("td").eq(2).text().trim();
    if (displayName !== "") {
      names.set(slug, displayName);
    }
  });

  return names;
}

export function parseStandings(html: string): StandingDecklistRow[] {
  const $ = cheerio.load(html);
  const rows: StandingDecklistRow[] = [];

  $("tr[data-placing][data-name]").each((_, row) => {
    const $row = $(row);
    const decklistPath = $row.find('a[href$="/decklist"]').attr("href") ?? "";
    if (decklistPath === "") return;

    const playerPath = $row.find('a[href*="/player/"]').not('[href$="/decklist"]').attr("href") ?? "";
    const playerMatch = /\/player\/([^/?#]+)/.exec(playerPath);
    const metaPath = $row.find('a[href*="/metagame/"]').attr("href") ?? "";
    const metaMatch = /\/metagame\/([^/?#]+)/.exec(metaPath);
    const placing = Number.parseInt($row.attr("data-placing") ?? "", 10);

    if (playerMatch === null || metaMatch === null || Number.isNaN(placing)) return;

    rows.push({
      archetypeSlug: metaMatch[1],
      country: $row.attr("data-country") ?? "",
      decklistPath,
      placing,
      player: $row.attr("data-name") ?? "",
      playerSlug: playerMatch[1],
    });
  });

  return rows;
}
