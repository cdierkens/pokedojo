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
  readonly event: string;
  readonly hostCountry: string;
  readonly players: number;
  readonly url: string;
  readonly winner: string;
}

interface HedrickRow {
  readonly deck: string;
  readonly event: string;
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
    const [date, event, hostCountry, players, winner, deck, url] = cells;
    const linkMatch = /\]\((https:\/\/limitlesstcg\.com\/tournaments\/\d+)\)$/u.exec(url ?? "");
    return {
      date: date ?? "",
      deck: deck ?? "",
      event: stripMarkdownLink(event ?? ""),
      hostCountry: hostCountry ?? "",
      players: Number((players ?? "").replace(/,/g, "")),
      url: linkMatch?.[1] ?? "",
      winner: winner ?? "",
    };
  });
}

function extractHedrickRows(article: string): readonly HedrickRow[] {
  const heading = "### Hedrick's 2026 Top 8 finishes";
  const headingStart = article.indexOf(heading);
  expect(headingStart).toBeGreaterThan(-1);
  const afterHeading = article.slice(headingStart + heading.length);
  const tableStart = afterHeading.indexOf("| Event | Placement | Deck |");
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
  return tableLines.slice(2).map((line) => {
    const [event, placement, deck] = line
      .slice(1, -1)
      .split("|")
      .map((cell) => cell.trim());
    return {
      deck: deck ?? "",
      event: stripMarkdownLink(event ?? ""),
      placement: placement ?? "",
    };
  });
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

function stripMarkdownLink(cell: string): string {
  const match = /^\[([^\]]+)\]\([^)]+\)$/u.exec(cell);
  return match?.[1] ?? cell;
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
    expect(html).toMatch(/<dl[^>]*class="[^"]*grid[^"]*grid-cols-2[^"]*gap-4[^"]*md:grid-cols-4[^"]*"/u);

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
  });

  it("keeps the 37-event appendix table internally consistent", () => {
    const rows = extractEventRows(raw);

    expect(rows).toHaveLength(37);
    const urls = rows.map((row) => row.url);
    expect(new Set(urls).size).toBe(37);
    for (const row of rows) {
      expect(row.url).toMatch(/^https:\/\/limitlesstcg\.com\/tournaments\/\d+$/u);
      expect(row.date).toMatch(/^2026-\d{2}-\d{2}$/u);
      expect(row.players).toBeGreaterThan(0);
    }

    expect(rows.reduce((sum, row) => sum + row.players, 0)).toBe(67_973);
    expect(new Set(rows.map((row) => row.hostCountry)).size).toBe(19);

    const winnerCounts = new Map<string, number>();
    for (const row of rows) {
      winnerCounts.set(row.winner, (winnerCounts.get(row.winner) ?? 0) + 1);
    }
    expect(winnerCounts.get("Andrew Hedrick")).toBe(3);
    expect(winnerCounts.get("Matias Matricardi")).toBe(2);

    const deckCounts = new Map<string, number>();
    for (const row of rows) {
      deckCounts.set(row.deck, (deckCounts.get(row.deck) ?? 0) + 1);
    }
    expect(deckCounts.get("Dragapult")).toBe(7);
    expect(deckCounts.get("Basic Box")).toBe(3);
    expect(deckCounts.get("Mega Absol Box")).toBe(3);
    expect(deckCounts.get("Gholdengo Lunatone")).toBe(3);
  });

  it("lists Hedrick's four 2026 Top 8 finishes in order", () => {
    const rows = extractHedrickRows(raw);

    expect(rows).toEqual([
      { deck: "Dragapult", event: "Regional Los Angeles, CA", placement: "1st" },
      { deck: "Dragapult", event: "Regional Indianapolis, IN", placement: "6th" },
      { deck: "Dragapult", event: "World Championships 2026", placement: "1st" },
      { deck: "Dragapult", event: "Regional Puebla", placement: "1st" },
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
    const bodyWords = countWords(content.slice(0, methodStart));
    expect(bodyWords).toBeGreaterThanOrEqual(1_500);
    expect(bodyWords).toBeLessThanOrEqual(2_000);

    expect(content).not.toMatch(/\bfetch\s*\(/u);
    expect(content).not.toMatch(/^\s*import\s/mu);
  });
});
