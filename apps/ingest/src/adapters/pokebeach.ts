/**
 * PokéBeach adapter — scrapes news articles, set reveals, and competitive content.
 *
 * Requires a pre-captured browser context (via `pnpm context:capture pokebeach`)
 * because the site has anti-bot protection.
 */
import * as cheerio from "cheerio";
import { Effect } from "effect";

import type { NewsletterItem } from "./newsletter-item.js";

import {
  type BrowserLaunchError,
  BrowserScraper,
  type ContextNotFoundError,
  type NavigationError,
  type StaleContextError,
} from "../browser-scrape.js";

// --- Errors ---

export class PokeBeachParseError {
  readonly _tag = "PokeBeachParseError";
  constructor(
    readonly url: string,
    readonly reason: string,
  ) {}
}

// --- URLs ---

const POKEBEACH_HOME = "https://www.pokebeach.com/";
const POKEBEACH_NEWS = "https://www.pokebeach.com/category/pokemon-tcg";

// --- Implementation ---

export function scrapeLatestArticles(): Effect.Effect<
  NewsletterItem[],
  BrowserLaunchError | ContextNotFoundError | NavigationError | PokeBeachParseError | StaleContextError,
  BrowserScraper
> {
  return Effect.gen(function* () {
    const scraper = yield* BrowserScraper;
    const result = yield* scraper.scrapeWithContext(
      "pokebeach",
      POKEBEACH_NEWS,
    );

    const parsed = parseArticleListing(result.html);

    if (parsed.length === 0) {
      // Fall back to homepage if category page structure changed
      const homeResult = yield* scraper.scrapeWithContext(
        "pokebeach",
        POKEBEACH_HOME,
      );
      const homeParsed = parseArticleListing(homeResult.html);

      if (homeParsed.length === 0) {
        yield* Effect.fail(
          new PokeBeachParseError(
            POKEBEACH_NEWS,
            "No articles found — page structure may have changed",
          ),
        );
      }

      return homeParsed.map((item) => ({
        ...item,
        rawHtml: undefined,
        source: "pokebeach" as const,
      }));
    }

    return parsed.map((item) => ({
      ...item,
      rawHtml: undefined,
      source: "pokebeach" as const,
    }));
  });
}

// --- Public API ---

function parseArticleListing(
  html: string,
): Omit<NewsletterItem, "rawHtml" | "source">[] {
  const $ = cheerio.load(html);
  const items: Omit<NewsletterItem, "rawHtml" | "source">[] = [];

  // PokéBeach uses article elements with standard blog structure
  $("article, .post, [class*='entry'], [class*='article']").each((_, el) => {
    const $el = $(el);
    const titleEl = $el.find("h2 a, h3 a, .entry-title a, [class*='title'] a").first();
    const dateEl = $el.find("time, .entry-date, [class*='date'], [datetime]").first();
    const summaryEl = $el.find(".entry-content p, .excerpt, [class*='summary']").first();
    const imgEl = $el.find("img").first();

    const title = titleEl.text().trim();
    const href = titleEl.attr("href");
    const dateStr = dateEl.attr("datetime") ?? dateEl.text().trim() ?? "";
    const summary = summaryEl.text().trim();
    const imageUrl = imgEl.attr("src") ?? undefined;

    if (!title || !href) return;

    const url = href.startsWith("http")
      ? href
      : `https://www.pokebeach.com${href}`;

    // Categorize based on title/content signals
    const lowerTitle = title.toLowerCase();
    const category = lowerTitle.includes("reveal") ||
      lowerTitle.includes("card image") ||
      lowerTitle.includes("new cards")
      ? ("set-reveal" as const)
      : lowerTitle.includes("tournament") ||
          lowerTitle.includes("results") ||
          lowerTitle.includes("winning")
        ? ("tournament-results" as const)
        : lowerTitle.includes("meta") ||
            lowerTitle.includes("deck") ||
            lowerTitle.includes("strategy")
          ? ("strategy" as const)
          : lowerTitle.includes("rule") || lowerTitle.includes("ban")
            ? ("rules-update" as const)
            : ("news" as const);

    items.push({
      category,
      imageUrl,
      publishedAt: dateStr || new Date().toISOString(),
      summary: summary.slice(0, 300) || title,
      title,
      url,
    });
  });

  return items;
}
