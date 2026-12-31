import Markdown from "markdown-to-jsx";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { MDXComponents } from "~/features/articles/mdx-components";
import { parseArticleFile } from "~/lib/frontmatter";

const WEB_ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const ARTICLE_PATH = join(WEB_ROOT, "app/content/articles/2026-pokemon-tcg-wrapped.mdx");

interface EventRow {
  readonly date: string;
  readonly deck: string;
  readonly decklistUrl: string;
  readonly event: string;
  readonly eventUrl: string;
  readonly hostCountry: string;
  readonly players: number;
  readonly url: string;
  readonly winner: string;
}

interface HedrickRow {
  readonly deck: string;
  readonly decklistLabel: string;
  readonly decklistUrl: string;
  readonly event: string;
  readonly eventUrl: string;
  readonly placement: string;
}

function countWords(text: string): number {
  const withoutTables = text
    .split("\n")
    .filter((line) => !line.trim().startsWith("|"))
    .join("\n");
  const withoutTags = withoutTables.replace(/<[^>]+>/gu, " ");
  const withoutLinks = withoutTags.replace(/\[([^\]]+)\]\([^)]+\)/gu, "$1");
  const withoutMarkup = withoutLinks.replace(/[#*_`>-]/gu, " ");
  return withoutMarkup
    .split(/\s+/u)
    .filter((token) => /[A-Za-z0-9]/u.test(token)).length;
}

function extractEventRows(article: string): readonly EventRow[] {
  const detailsStart = article.indexOf("<details>");
  const detailsEnd = article.indexOf("</details>", detailsStart);
  expect(detailsStart).toBeGreaterThan(-1);
  expect(detailsEnd).toBeGreaterThan(detailsStart);
  const details = article.slice(detailsStart, detailsEnd);
  const tableStart = details.indexOf("| Date | Event | Host country | Players | Winner | Winning deck | Limitless URL |");
  expect(tableStart).toBeGreaterThan(-1);
  const rows = parseTableRows(details.slice(tableStart));
  return rows.map((cells) => {
    const [date, eventCell, hostCountry, players, winner, deckCell, urlCell] = cells;
    const eventLink = parseMarkdownLink(eventCell ?? "");
    const deckLink = parseMarkdownLink(deckCell ?? "");
    const urlLink = parseMarkdownLink(urlCell ?? "");
    return {
      date: date ?? "",
      deck: deckLink.text,
      decklistUrl: deckLink.url,
      event: eventLink.text,
      eventUrl: eventLink.url,
      hostCountry: hostCountry ?? "",
      players: Number((players ?? "").replace(/,/g, "")),
      url: urlLink.url,
      winner: winner ?? "",
    };
  });
}

function extractHedrickRows(article: string): readonly HedrickRow[] {
  const rows = extractSectionTable(
    article,
    "### Hedrick's 2026 Top 8 finishes",
    "| Event | Placement | Deck | Decklist |",
  );
  return rows.map(([eventCell, placement, deck, decklistCell]) => {
    const eventLink = parseMarkdownLink(eventCell ?? "");
    const decklistLink = parseMarkdownLink(decklistCell ?? "");
    return {
      deck: deck ?? "",
      decklistLabel: decklistLink.text,
      decklistUrl: decklistLink.url,
      event: eventLink.text,
      eventUrl: eventLink.url,
      placement: placement ?? "",
    };
  });
}

function extractSectionTable(article: string, heading: string, headerLine: string): readonly string[][] {
  const start = article.indexOf(heading);
  expect(start).toBeGreaterThan(-1);
  const afterHeading = article.slice(start + heading.length);
  const tableStart = afterHeading.indexOf(headerLine);
  expect(tableStart).toBeGreaterThan(-1);
  const lines = afterHeading
    .slice(tableStart)
    .split("\n")
    .map((line) => line.trim());
  const tableLines: string[] = [];
  for (const line of lines) {
    if (line.startsWith("|")) {
      tableLines.push(line);
    } else if (tableLines.length > 0) {
      break;
    }
  }
  return tableLines.slice(2).map((line) =>
    line
      .slice(1, -1)
      .split("|")
      .map((cell) => cell.trim()),
  );
}

function isValidCalendarDate(value: string): boolean {
  if (!/^2026-\d{2}-\d{2}$/u.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return (
    !Number.isNaN(date.getTime()) &&
    date.toISOString().slice(0, 10) === value &&
    value >= "2026-01-01" &&
    value <= "2026-12-31"
  );
}

function parseMarkdownLink(cell: string): { readonly text: string; readonly url: string } {
  const match = /^\[([^\]]+)\]\(([^)]+)\)$/u.exec(cell);
  return match === null ? { text: cell, url: "" } : { text: match[1] ?? "", url: match[2] ?? "" };
}

function parseTableRows(section: string): readonly string[][] {
  const lines = section
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.startsWith("|"));
  return lines.slice(2).map((line) =>
    line
      .slice(1, -1)
      .split("|")
      .map((cell) => cell.trim()),
  );
}

describe("2026 Pokemon TCG Wrapped article", () => {
  const raw = readFileSync(ARTICLE_PATH, "utf8");
  const { content, frontmatter } = parseArticleFile(ARTICLE_PATH);

  it("has the planned frontmatter metadata", () => {
    expect(frontmatter).toEqual({
      category: "Year in Review",
      description:
        "A data-backed look back at the 2026 professional Pokemon TCG season: the players, decks, and moments that defined the year.",
      publishedAt: "2026-12-31",
      title: "2026 Pokemon TCG Wrapped",
    });
  });

  it("renders all Stat cards, the award Callout, the Worlds YouTube embed, and wrapped tables through shared MDX components", () => {
    const html = renderToStaticMarkup(
      createElement(Markdown, { options: { overrides: MDXComponents } }, content),
    );

    const statPatterns = [
      ["Official events", "37"],
      ["Host countries", "19"],
      ["Player entries", "67,973"],
      ["Andrew Hedrick wins", "3"],
    ] as const;
    for (const [label, value] of statPatterns) {
      expect(html).toContain(`>${label}</dt>`);
      expect(html).toContain(`>${value}</dd>`);
    }
    expect(html).toContain("Including Worlds 2026");
    expect(html).toMatch(
      /<dl[^>]*class="[^"]*not-prose[^"]*grid[^"]*grid-cols-2[^"]*gap-4[^"]*md:grid-cols-4[^"]*my-8[^"]*"/u,
    );

    expect(html).toMatch(
      /<div class="[^"]*border-status-positive\/50[^"]*not-prose my-6[^"]*"><svg[^>]*>.*?<h5[^>]*>Player of the Year<\/h5>/su,
    );
    expect(html).toContain(">Player of the Year</h5>");
    expect(html).toContain(
      "Andrew Hedrick won three official 2026 events, including the World Championship.",
    );

    expect(html).toContain(
      'src="https://www.youtube-nocookie.com/embed/KQ-32rHXKM8?start=13"',
    );
    expect(html).toContain(
      'title="2026 World Championships Finals: Andrew Hedrick vs Diego Cassiraga"',
    );

    const tableCount = (html.match(/<table/gu) ?? []).length;
    expect(tableCount).toBeGreaterThanOrEqual(3);
    const wrappedTableCount = (
      html.match(/<div class="my-6 w-full overflow-x-auto">\s*<table/gu) ?? []
    ).length;
    expect(wrappedTableCount).toBe(tableCount);
    expect(Object.hasOwn(MDXComponents, "table")).toBe(false);

    const attributeUrls = [...html.matchAll(/\b(?:href|src)="([^"]*)"/gu)].map(
      (match) => match[1] ?? "",
    );
    expect(attributeUrls.length).toBeGreaterThan(0);
    for (const url of attributeUrls) {
      expect(url.startsWith("https://"), `non-https rendered link ${url}`).toBe(true);
    }

    expect(html).toMatch(/<canvas[^>]*aria-hidden="true"[^>]*class="[^"]*pointer-events-none[^"]*fixed[^"]*inset-0[^"]*"/u);
  });

  it("pins the article route to the shared MDX overrides", () => {
    const routeSource = readFileSync(
      join(WEB_ROOT, "app/routes/articles.$slug.tsx"),
      "utf8",
    );
    expect(routeSource).toContain(
      'import { MDXComponents } from "~/features/articles/mdx-components";',
    );
    expect(routeSource).toContain("options={{ overrides: MDXComponents }}");
    expect(routeSource).not.toMatch(/const MDXComponents\s*=/u);
  });

  it("keeps the 37-event appendix table internally consistent", () => {
    const rows = extractEventRows(raw);

    expect(rows).toHaveLength(37);
    const urls = rows.map((row) => row.url);
    expect(new Set(urls).size).toBe(37);
    const decklistUrls = rows.map((row) => row.decklistUrl);
    expect(new Set(decklistUrls).size).toBe(35);
    expect(raw).not.toMatch(/\/tournaments\/\d+\/decklists/u);
    const expectedDecklists = new Map([
      ["515", "https://limitlesstcg.com/decks/list/28752"],
      ["517", "https://limitlesstcg.com/decks/list/23944"],
      ["518", "https://limitlesstcg.com/decks/list/28249"],
      ["529", "https://limitlesstcg.com/decks/list/23063"],
      ["530", "https://limitlesstcg.com/decks/list/23387"],
      ["531", "https://limitlesstcg.com/decks/list/23604"],
      ["532", "https://limitlesstcg.com/decks/list/23722"],
      ["533", "https://limitlesstcg.com/decks/list/25398"],
      ["534", "https://limitlesstcg.com/decks/list/25918"],
      ["535", "https://limitlesstcg.com/decks/list/26823"],
      ["536", "https://limitlesstcg.com/decks/list/26835"],
      ["538", "https://limitlesstcg.com/decks/list/22754"],
      ["539", "https://limitlesstcg.com/decks/list/26243"],
      ["540", "https://limitlesstcg.com/decks/list/27927"],
      ["542", "https://limitlesstcg.com/decks/list/22913"],
      ["543", "https://limitlesstcg.com/decks/list/24816"],
      ["544", "https://limitlesstcg.com/decks/list/27142"],
      ["550", "https://limitlesstcg.com/decks/list/27431"],
      ["551", "https://limitlesstcg.com/decks/list/21752"],
      ["552", "https://limitlesstcg.com/decks/list/25610"],
      ["553", "https://limitlesstcg.com/decks/list/23624"],
      ["558", "https://limitlesstcg.com/decks/list/26507"],
      ["559", "https://limitlesstcg.com/decks/list/27608"],
      ["560", "https://limitlesstcg.com/decks/list/24757"],
      ["563", "https://limitlesstcg.com/decks/list/25608"],
      ["574", "https://limitlesstcg.com/decks/list/31359"],
      ["577", "https://limitlesstcg.com/decks/list/29001"],
      ["578", "https://limitlesstcg.com/decks/list/29182"],
      ["579", "https://limitlesstcg.com/decks/list/29493"],
      ["580", "https://limitlesstcg.com/decks/list/27175"],
      ["581", "https://limitlesstcg.com/decks/list/29678"],
      ["582", "https://limitlesstcg.com/decks/list/29659"],
      ["583", "https://limitlesstcg.com/decks/list/29678"],
      ["584", "https://limitlesstcg.com/decks/list/30165"],
      ["585", "https://limitlesstcg.com/decks/list/29678"],
      ["586", "https://limitlesstcg.com/decks/list/31414"],
      ["587", "https://limitlesstcg.com/decks/list/32026"],
    ]);
    expect(expectedDecklists.size).toBe(37);
    for (const row of rows) {
      expect(row.url).toMatch(/^https:\/\/limitlesstcg\.com\/tournaments\/\d+$/u);
      expect(row.eventUrl).toBe(row.url);
      expect(row.decklistUrl).toMatch(/^https:\/\/limitlesstcg\.com\/decks\/list\/\d+$/u);
      const tournamentId = row.url.split("/").at(-1) ?? "";
      expect(row.decklistUrl, `${row.event} (${tournamentId})`).toBe(
        expectedDecklists.get(tournamentId),
      );
      expect(isValidCalendarDate(row.date)).toBe(true);
      expect(row.players).toBeGreaterThan(0);
    }
    expect(rows.map((row) => row.date)).toEqual(rows.map((row) => row.date).sort());

    expect(rows.reduce((sum, row) => sum + row.players, 0)).toBe(67_973);
    expect(new Set(rows.map((row) => row.hostCountry)).size).toBe(19);

    const winnerCounts = new Map<string, number>();
    for (const row of rows) {
      winnerCounts.set(row.winner, (winnerCounts.get(row.winner) ?? 0) + 1);
    }
    expect(winnerCounts.size).toBe(34);
    expect(
      [...winnerCounts.entries()].filter(([, count]) => count > 1).sort(),
    ).toEqual([
      ["Andrew Hedrick", 3],
      ["Matias Matricardi", 2],
    ]);

    const deckCounts = new Map<string, number>();
    for (const row of rows) {
      deckCounts.set(row.deck, (deckCounts.get(row.deck) ?? 0) + 1);
    }
    expect(
      Object.fromEntries([...deckCounts.entries()].sort(([a], [b]) => a.localeCompare(b))),
    ).toEqual({
      "Alakazam Dudunsparce": 1,
      "Alakazam Dusknoir": 1,
      "Basic Box": 3,
      Ceruledge: 1,
      "Charizard Noctowl": 1,
      Dragapult: 7,
      "Dragapult Dudunsparce": 2,
      "Dragapult Dusknoir": 1,
      Gardevoir: 2,
      "Gardevoir Jellicent": 1,
      "Gholdengo Lunatone": 3,
      "Grimmsnarl Froslass": 2,
      "Hop's Trevenant": 1,
      Hydrapple: 1,
      "Lillie's Clefairy": 1,
      "Lopunny Dudunsparce": 1,
      "Mega Absol Box": 3,
      "N's Zoroark": 2,
      "Ogerpon Meganium": 1,
      Slowking: 2,
    });
    expect(new Set(rows.slice(0, 12).map((row) => row.deck)).size).toBe(8);
  });

  it("pins corrected prose claims and citations to the appendix", () => {
    const rows = extractEventRows(raw);
    const byUrl = new Map(rows.map((row) => [row.url, row]));
    const body = raw.slice(0, raw.indexOf("## Method and sources"));

    expect(body).toContain(
      "This is a calendar-year recap, not a single championship season: it includes the close of the 2026 season and the early 2027 season majors played in fall 2026.",
    );
    expect(body).toContain(
      "([winning list](https://limitlesstcg.com/decks/list/29678))",
    );
    expect(raw).not.toContain("[event decklists]");
    expect(raw).not.toContain("[Event decklists]");
    expect(new Set(rows.slice(0, 12).map((row) => row.deck)).size).toBe(8);
    expect(body).toContain("Eight different decks won the first twelve events of the year.");

    expect(body).toContain(
      "as did Slowking with wins in [Gdańsk](https://limitlesstcg.com/tournaments/584) and [Stuttgart](https://limitlesstcg.com/tournaments/586)",
    );
    expect(byUrl.get("https://limitlesstcg.com/tournaments/584")?.deck).toBe("Slowking");
    expect(byUrl.get("https://limitlesstcg.com/tournaments/586")?.deck).toBe("Slowking");

    expect(body).toContain("237 different players reached a Top 8");
    expect(body).toContain("Brent Tonisson made five Top 8s without winning a title");
    expect(body).toContain("Tord Reklev matched Hedrick's four Top 8 appearances without a win");
    expect(body).toContain(
      "[EUIC in London](https://limitlesstcg.com/tournaments/517) was the largest event at 4,010 players",
    );
    expect(body).toContain(
      "[Special Event Auckland](https://limitlesstcg.com/tournaments/531) was the smallest at 80",
    );

    const deckLabels = new Set(rows.map((row) => row.deck));
    const deckByDecklistUrl = new Map(rows.map((row) => [row.decklistUrl, row.deck]));
    const deckLinks = [...body.matchAll(/\[([^\]]+)\]\((https:\/\/limitlesstcg\.com\/[^)]+)\)/gu)]
      .map((match) => ({ text: match[1] ?? "", url: match[2] ?? "" }))
      .filter((link) => deckLabels.has(link.text));
    expect(deckLinks.length).toBeGreaterThan(0);
    for (const link of deckLinks) {
      const deck = byUrl.get(link.url)?.deck ?? deckByDecklistUrl.get(link.url);
      expect(deck, `${link.text} -> ${link.url}`).toBe(link.text);
    }
    expect(deckLinks.some((link) => link.url.includes("/decks/list/"))).toBe(true);

    const outlookStart = raw.indexOf("## What to watch in 2027");
    expect(outlookStart).toBeGreaterThan(-1);
    const outlook =
      raw
        .slice(outlookStart)
        .split("\n\n")
        .find((paragraph) => paragraph.includes("Basic Box winning")) ?? "";
    expect(outlook).toContain(
      "Basic Box winning [Baltimore](https://pokedojo.pro/articles/baltimore-2027-tcg-recap), [Nice](https://limitlesstcg.com/tournaments/582), and [Las Vegas](https://limitlesstcg.com/tournaments/587)",
    );
    expect(outlook).toContain(
      "Dragapult winning [Brisbane](https://pokedojo.pro/articles/brisbane-2027-tcg-recap) and [Louisville](https://pokedojo.pro/articles/louisville-2027-tcg-recap)",
    );
    expect(outlook).toContain(
      "Slowking taking [Gdańsk](https://limitlesstcg.com/tournaments/584) and [Stuttgart](https://limitlesstcg.com/tournaments/586)",
    );
    expect(outlook).toContain(
      "Alakazam Dusknoir winning [Frankfurt](https://pokedojo.pro/articles/frankfurt-2027-tcg-recap)",
    );
    expect(byUrl.get("https://limitlesstcg.com/tournaments/577")?.deck).toBe("Basic Box");
    expect(byUrl.get("https://limitlesstcg.com/tournaments/578")?.deck).toBe("Dragapult");
    expect(byUrl.get("https://limitlesstcg.com/tournaments/579")?.deck).toBe("Alakazam Dusknoir");
    expect(byUrl.get("https://limitlesstcg.com/tournaments/581")?.deck).toBe("Dragapult");
    expect(byUrl.get("https://limitlesstcg.com/tournaments/582")?.deck).toBe("Basic Box");
    expect(byUrl.get("https://limitlesstcg.com/tournaments/587")?.deck).toBe("Basic Box");
  });

  it("keeps the year-in-numbers table aligned with the appendix", () => {
    const rows = extractSectionTable(
      raw,
      "## The year in numbers",
      "| Season snapshot | 2026 total | Source |",
    );
    const values = new Map(rows.map(([label, value]) => [label, value]));
    expect(values).toEqual(
      new Map([
        ["Distinct event champions", "34"],
        ["Distinct winning deck labels", "20"],
        ["Host countries", "19"],
        ["Official events", "37"],
        ["Player entries", "67,973"],
        ["Rank-1 finishes, Dragapult", "7"],
        ["Repeat champions", "Andrew Hedrick (3), Matias Matricardi (2)"],
        ["Top 8 appearances, Dragapult", "55"],
      ]),
    );
  });

  it("lists Hedrick's four 2026 Top 8 finishes in order with matching source links", () => {
    const rows = extractHedrickRows(raw);

    expect(rows).toEqual([
      {
        deck: "Dragapult",
        decklistLabel: "Winning list",
        decklistUrl: "https://limitlesstcg.com/decks/list/26507",
        event: "Regional Los Angeles, CA",
        eventUrl: "https://limitlesstcg.com/tournaments/558",
        placement: "1st",
      },
      {
        deck: "Dragapult",
        decklistLabel: "Decklist",
        decklistUrl: "https://limitlesstcg.com/decks/list/27612",
        event: "Regional Indianapolis, IN",
        eventUrl: "https://limitlesstcg.com/tournaments/559",
        placement: "6th",
      },
      {
        deck: "Dragapult",
        decklistLabel: "Winning list",
        decklistUrl: "https://limitlesstcg.com/decks/list/28752",
        event: "World Championships 2026",
        eventUrl: "https://limitlesstcg.com/tournaments/515",
        placement: "1st",
      },
      {
        deck: "Dragapult",
        decklistLabel: "Winning list",
        decklistUrl: "https://limitlesstcg.com/decks/list/29678",
        event: "Regional Puebla",
        eventUrl: "https://limitlesstcg.com/tournaments/583",
        placement: "1st",
      },
    ]);
  });

  it("contains every required section and a 1,500 to 2,000 word body before Method and sources", () => {
    const requiredHeadings = [
      "# 2026 Pokemon TCG Wrapped",
      "## The year in numbers",
      "## Player of the Year: Andrew Hedrick",
      "### Hedrick's 2026 Top 8 finishes",
      "## Deck of the Year: Dragapult",
      "## The meta shift",
      "## Moment of the Year",
      "## What to watch in 2027",
      "## Method and sources",
    ];
    for (const heading of requiredHeadings) {
      expect(content.split("\n")).toContain(heading);
    }

    const methodStart = content.indexOf("## Method and sources");
    expect(methodStart).toBeGreaterThan(-1);
    const body = content.slice(0, methodStart);
    const bodyWords = countWords(body);
    expect(bodyWords).toBeGreaterThanOrEqual(1_500);
    expect(bodyWords).toBeLessThanOrEqual(2_000);

    expect(body).toMatch(/Dragapult filled \[55[^\]]*\]\(https:\/\/limitlesstcg\.com\/tournaments[^)]*\)/u);
    expect(body).toMatch(/further \[29\]\(https:\/\/limitlesstcg\.com\/tournaments[^)]*\)/u);

    const links = [...content.matchAll(/\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/gu)].map(
      (match) => match[1] ?? "",
    );
    expect(links.length).toBeGreaterThan(0);
    for (const link of links) {
      expect(link.startsWith("https://"), `relative or non-https link ${link}`).toBe(true);
    }

    expect(content).not.toMatch(/\bfetch\s*\(/u);
    expect(content).not.toMatch(/^\s*import\s/mu);
  });
});
