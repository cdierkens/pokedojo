import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const WEB_ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const ARTICLE_PATH = join(WEB_ROOT, "app/content/articles/track-matches-deck-workshop.mdx");
const PUBLIC_DIR = join(WEB_ROOT, "public");
const PNG_SIGNATURE = "89504e470d0a1a0a";
const EXPECTED_FIGURES = [
  {
    alt: "The Slowking deck page with the Add game panel open and a winning battle log pasted in",
    caption: "Pasting a TCG Live log on the deck page. Result and stats are read from the log.",
    height: 1800,
    mobileHeight: 1688,
    mobileSrc: "/images/articles/track-matches-deck-workshop/mobile/01-paste-game.png",
    mobileWidth: 780,
    section: "### Log a game",
    src: "/images/articles/track-matches-deck-workshop/01-paste-game.png",
    width: 2560,
  },
  {
    alt: "The game review page for a Slowking win against MysticMoth, showing the result summary and turn-by-turn playback",
    caption: "The game review: result, turns, prizes and knockouts first, then the full play-by-play.",
    height: 1800,
    mobileHeight: 1688,
    mobileSrc: "/images/articles/track-matches-deck-workshop/mobile/02-game-review.png",
    mobileWidth: 780,
    section: "### Read the game",
    src: "/images/articles/track-matches-deck-workshop/02-game-review.png",
    width: 2560,
  },
  {
    alt: "The Matchups table on the Slowking deck page, with records, win rates, expected win rates from baselines, and average turns for four opponent archetypes",
    caption: "The Matchups table across the deck lineage, with each matchup's record, win rate, tournament baseline and average turns.",
    height: 654,
    mobileHeight: 878,
    mobileSrc: "/images/articles/track-matches-deck-workshop/mobile/03-matchups.png",
    mobileWidth: 684,
    section: "### Watch the matchup table",
    src: "/images/articles/track-matches-deck-workshop/03-matchups.png",
    width: 1696,
  },
  {
    alt: "The Connect PTCGL Tracker page with a Gaming PC device, the minted config JSON, and the connected device list",
    caption: "Adding a device shows the destination config once. Paste it into the tracker's Sync settings.",
    height: 2252,
    mobileHeight: 2356,
    mobileSrc: "/images/articles/track-matches-deck-workshop/mobile/05-connect-tracker.png",
    mobileWidth: 780,
    section: "### Connect it once",
    src: "/images/articles/track-matches-deck-workshop/05-connect-tracker.png",
    width: 2560,
  },
  {
    alt: "The Workshop Inbox with four pending tracker logs, the first showing a Beedrill deck hint, and two rows selected for assignment to the Slowking deck",
    caption: "Logs delivered by PTCGL Tracker wait in the Inbox until you assign them to a deck.",
    height: 1800,
    mobileHeight: 1688,
    mobileSrc: "/images/articles/track-matches-deck-workshop/mobile/04-inbox.png",
    mobileWidth: 780,
    section: "### Play, then clear the Inbox",
    src: "/images/articles/track-matches-deck-workshop/04-inbox.png",
    width: 2560,
  },
] as const;

interface ParsedFigure {
  readonly attrs: ReadonlyMap<string, string>;
  readonly section: string;
}

function parseFigures(article: string): readonly ParsedFigure[] {
  const figures: ParsedFigure[] = [];
  const tagPattern = /<Figure\s+([^>]*?)\s*\/>/gu;
  for (const match of article.matchAll(tagPattern)) {
    const attrs = new Map<string, string>();
    const body = match[1] ?? "";
    for (const attr of body.matchAll(/(\w+)=(?:"([^"]*)"|\{(\d+)\})/gu)) {
      const name = attr[1] ?? "";
      expect(attrs.has(name), `duplicate attribute ${name}`).toBe(false);
      attrs.set(name, attr[2] ?? attr[3] ?? "");
    }
    const section =
      article
        .slice(0, match.index)
        .split("\n")
        .filter((line) => line.startsWith("## ") || line.startsWith("### "))
        .at(-1) ?? "";
    figures.push({ attrs, section });
  }
  return figures;
}

function pngSize(path: string): { readonly height: number; readonly width: number } {
  const buffer = readFileSync(path);
  expect(buffer.length).toBeGreaterThan(24);
  expect(buffer.subarray(0, 8).toString("hex")).toBe(PNG_SIGNATURE);
  return { height: buffer.readUInt32BE(20), width: buffer.readUInt32BE(16) };
}

describe("track-matches-deck-workshop article figures", () => {
  const article = readFileSync(ARTICLE_PATH, "utf8");
  const figures = parseFigures(article);

  it("uses the five planned figures in section order", () => {
    expect(figures.map((figure) => figure.attrs.get("src"))).toEqual(
      EXPECTED_FIGURES.map((figure) => figure.src),
    );
    for (const [index, figure] of figures.entries()) {
      const expected = EXPECTED_FIGURES[index];
      expect(figure.section).toBe(expected?.section);
      expect([...figure.attrs.keys()].sort()).toEqual([
        "alt",
        "caption",
        "height",
        "mobileHeight",
        "mobileSrc",
        "mobileWidth",
        "src",
        "width",
      ]);
      expect(figure.attrs.get("alt")).toBe(expected?.alt);
      expect(figure.attrs.get("caption")).toBe(expected?.caption);
      expect(figure.attrs.get("width")).toBe(String(expected?.width));
      expect(figure.attrs.get("height")).toBe(String(expected?.height));
      expect(figure.attrs.get("mobileSrc")).toBe(expected?.mobileSrc);
      expect(figure.attrs.get("mobileWidth")).toBe(String(expected?.mobileWidth));
      expect(figure.attrs.get("mobileHeight")).toBe(String(expected?.mobileHeight));
    }
  });

  it("points every desktop and mobile figure at a non-empty PNG with matching dimensions", () => {
    for (const figure of figures) {
      for (const variant of [
        { height: "height", src: "src", width: "width" },
        { height: "mobileHeight", src: "mobileSrc", width: "mobileWidth" },
      ] as const) {
        const src = figure.attrs.get(variant.src) ?? "";
        expect(src.startsWith("/images/articles/")).toBe(true);
        const size = pngSize(join(PUBLIC_DIR, src));
        expect(size.width).toBeGreaterThan(0);
        expect(size.height).toBeGreaterThan(0);
        const width = Number(figure.attrs.get(variant.width));
        const height = Number(figure.attrs.get(variant.height));
        expect(Number.isInteger(width)).toBe(true);
        expect(Number.isInteger(height)).toBe(true);
        expect({ height, width }).toEqual(size);
      }
    }
  });

  it("gives every figure non-empty alt text and caption", () => {
    for (const figure of figures) {
      expect((figure.attrs.get("alt") ?? "").trim()).not.toBe("");
      expect((figure.attrs.get("caption") ?? "").trim()).not.toBe("");
    }
  });

  it("links only to absolute PokeDojo and PokeDojo GitHub pages", () => {
    const links = [...article.matchAll(/\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/gu)].map(
      (match) => match[1] ?? "",
    );
    expect(links.length).toBeGreaterThan(0);
    for (const link of links) {
      expect(link.startsWith("https://")).toBe(true);
      const url = new URL(link);
      const allowed =
        url.hostname === "pokedojo.pro" ||
        (url.hostname === "github.com" && url.pathname.startsWith("/cdierkens/"));
      expect(allowed, `unexpected link target ${link}`).toBe(true);
    }
  });

  it("keeps relative route paths out of link targets", () => {
    expect(article).not.toMatch(/\]\(\//u);
  });
});
