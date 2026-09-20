import * as cheerio from "cheerio";

export interface ParsedPlayDecklist {
  readonly cards: readonly PlayDecklistCard[];
}

export interface PlayDecklistCard {
  readonly category: "energy" | "pokemon" | "trainer";
  readonly count: number;
  readonly name: string;
  readonly number: string;
  readonly set: string;
}

export function parsePlayDecklist(html: string): ParsedPlayDecklist {
  const $ = cheerio.load(html);
  const cards: PlayDecklistCard[] = [];

  $(".decklist .cards").each((_, group) => {
    const heading = $(group).find(".heading").first().text().trim().toLowerCase();
    const category = parseCategory(heading);
    if (category === null) return;

    $(group).find("p a[href*='/cards/'], p a[href*='limitlesstcg.com/cards/']").each((_, link) => {
      const text = $(link).text().trim();
      const countMatch = /^(\d+)\s+(.+)$/.exec(text);
      const href = $(link).attr("href") ?? "";
      const hrefMatch = /\/cards\/([^/]+)\/([^/?#]+)/.exec(href);
      if (countMatch === null || hrefMatch === null) return;

      cards.push({
        category,
        count: Number.parseInt(countMatch[1], 10),
        name: countMatch[2].replace(/\s+\([A-Z0-9.]+-[^)]+\)$/, ""),
        number: hrefMatch[2],
        set: hrefMatch[1],
      });
    });
  });

  return { cards };
}

function parseCategory(heading: string): null | PlayDecklistCard["category"] {
  if (heading.includes("pokémon") || heading.includes("pokemon")) return "pokemon";
  if (heading.includes("trainer")) return "trainer";
  if (heading.includes("energy")) return "energy";
  return null;
}
