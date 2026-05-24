/**
 * Pokemon.com adapter — scrapes official news, rules updates, and event info.
 *
 * Requires a pre-captured browser context (via `pnpm context:capture pokemon`)
 * because the site is behind Imperva WAF.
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

export class PokemonComParseError {
  readonly _tag = "PokemonComParseError";
  constructor(
    readonly url: string,
    readonly reason: string,
  ) {}
}

// --- URLs ---

const POKEMON_NEWS_URL = "https://www.pokemon.com/us/pokemon-news/";
const POKEMON_RULES_URL =
  "https://www.pokemon.com/us/pokemon-tcg/rules-resources/";

// --- Implementation ---

export function scrapeNews(): Effect.Effect<
  NewsletterItem[],
  BrowserLaunchError | ContextNotFoundError | NavigationError | PokemonComParseError | StaleContextError,
  BrowserScraper
> {
  return Effect.gen(function* () {
    const scraper = yield* BrowserScraper;
    const result = yield* scraper.scrapeWithContext(
      "pokemon",
      POKEMON_NEWS_URL,
    );

    const parsed = parseNewsPage(result.html);

    if (parsed.length === 0) {
      yield* Effect.fail(
        new PokemonComParseError(
          POKEMON_NEWS_URL,
          "No news items found — page structure may have changed",
        ),
      );
    }

    return parsed.map((item) => ({
      ...item,
      rawHtml: undefined,
      source: "pokemon.com" as const,
    }));
  });
}

// --- Public API ---

export function scrapeRulesPage(): Effect.Effect<
  NewsletterItem[],
  BrowserLaunchError | ContextNotFoundError | NavigationError | PokemonComParseError | StaleContextError,
  BrowserScraper
> {
  return Effect.gen(function* () {
    const scraper = yield* BrowserScraper;
    const result = yield* scraper.scrapeWithContext(
      "pokemon",
      POKEMON_RULES_URL,
    );

    const $ = cheerio.load(result.html);
    const items: NewsletterItem[] = [];

    // Look for PDF links, rule documents, ban lists
    $("a[href*='.pdf'], a[href*='rules'], a[href*='ban']").each((_, el) => {
      const $el = $(el);
      const title = $el.text().trim();
      const href = $el.attr("href");

      if (!title || !href) return;

      const url = href.startsWith("http")
        ? href
        : `https://www.pokemon.com${href}`;

      items.push({
        category: "rules-update",
        publishedAt: new Date().toISOString(),
        source: "pokemon.com",
        summary: `Official rules document: ${title}`,
        title,
        url,
      });
    });

    return items;
  });
}

function parseNewsPage(
  html: string,
): Omit<NewsletterItem, "rawHtml" | "source">[] {
  const $ = cheerio.load(html);
  const items: Omit<NewsletterItem, "rawHtml" | "source">[] = [];

  // Pokemon.com news listing page structure
  $("li.news-list-item, article, [class*='news']").each((_, el) => {
    const $el = $(el);
    const titleEl = $el.find("h3, h2, [class*='title']").first();
    const linkEl = $el.find("a").first();
    const dateEl = $el.find("time, [class*='date'], [datetime]").first();
    const summaryEl = $el.find("p, [class*='description']").first();
    const imgEl = $el.find("img").first();

    const title = titleEl.text().trim();
    const href = linkEl.attr("href");
    const dateStr =
      dateEl.attr("datetime") ?? dateEl.text().trim() ?? "";
    const summary = summaryEl.text().trim();
    const imageUrl = imgEl.attr("src") ?? undefined;

    if (!title || !href) return;

    const url = href.startsWith("http")
      ? href
      : `https://www.pokemon.com${href}`;

    // Categorize based on content signals
    const lowerTitle = title.toLowerCase();
    const category = lowerTitle.includes("rule") ||
      lowerTitle.includes("ban") ||
      lowerTitle.includes("regulation")
      ? ("rules-update" as const)
      : lowerTitle.includes("championship") ||
          lowerTitle.includes("tournament") ||
          lowerTitle.includes("regional")
        ? ("event-announcement" as const)
        : ("news" as const);

    items.push({
      category,
      imageUrl,
      publishedAt: dateStr || new Date().toISOString(),
      summary: summary || title,
      title,
      url,
    });
  });

  return items;
}
