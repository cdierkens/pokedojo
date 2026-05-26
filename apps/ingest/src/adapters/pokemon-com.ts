/**
 * Pokemon.com adapter — scrapes official news, rules updates, and event info.
 *
 * Requires a pre-captured browser context (via `pnpm context:capture pokemon`)
 * because the site is behind Imperva WAF.
 */
import * as cheerio from "cheerio";
import { Effect } from "effect";

import type { EnrichedNewsletterItem, NewsletterItem } from "./newsletter-item.js";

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
  EnrichedNewsletterItem[],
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
      sourceItemId: extractSlug(item.url),
    }));
  });
}

// --- Public API ---

export function scrapeRulesPage(): Effect.Effect<
  EnrichedNewsletterItem[],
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
    const items: EnrichedNewsletterItem[] = [];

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
        sourceItemId: extractSlug(url),
        summary: `Official rules document: ${title}`,
        title,
        url,
      });
    });

    return items;
  });
}

/** Extract a URL path slug for use as sourceItemId */
function extractSlug(url: string): string {
  if (!URL.canParse(url)) return url;
  const u = new URL(url);
  const segments = u.pathname.split("/").filter(Boolean);
  return segments[segments.length - 1] ?? u.pathname;
}

/** Convert date strings like "May 22, 2026" to ISO 8601 (YYYY-MM-DD) */
function normalizeDate(dateStr: string): string {
  if (!dateStr) return new Date().toISOString().slice(0, 10);
  const parsed = Date.parse(dateStr);
  if (Number.isNaN(parsed)) return new Date().toISOString().slice(0, 10);
  return new Date(parsed).toISOString().slice(0, 10);
}

/**
 * Parse the Pokemon.com /us/pokemon-news/ listing page.
 *
 * Actual structure (as of 2026-05):
 *   div.news-list > div.clear > ul > li > a[href] > div.content-block > div.news-article
 *     img[alt]
 *     div.news-wrapper > div.date-and-tags > p.date + p.tags
 *                       > h3 (title)
 *                       > p.hidden-mobile (description)
 */
function parseNewsPage(
  html: string,
): Omit<NewsletterItem, "rawHtml" | "source">[] {
  const $ = cheerio.load(html);
  const items: Omit<NewsletterItem, "rawHtml" | "source">[] = [];
  const seen = new Set<string>();

  $(".news-list li > a").each((_, el) => {
    const $a = $(el);
    const href = $a.attr("href");
    if (!href?.includes("/pokemon-news/")) return;

    const url = href.startsWith("http")
      ? href
      : `https://www.pokemon.com${href}`;

    // Deduplicate (page may render same article in featured + list)
    if (seen.has(url)) return;
    seen.add(url);

    const $article = $a.find(".news-article");
    const title = $article.find("h3").text().trim();
    const dateStr = $article.find("p.date").first().text().trim();
    const tags = $article.find("p.tags").text().trim();
    const summary = $article.find("p.hidden-mobile").text().trim();
    const imgSrc = $article.find("img").attr("src");

    if (!title) return;

    const imageUrl = imgSrc?.startsWith("http")
      ? imgSrc
      : imgSrc
        ? `https://www.pokemon.com${imgSrc}`
        : undefined;

    // Categorize based on tags and title
    const lower = `${title} ${tags}`.toLowerCase();
    const category = lower.includes("rule") ||
      lower.includes("ban") ||
      lower.includes("regulation")
      ? ("rules-update" as const)
      : lower.includes("championship") ||
          lower.includes("tournament") ||
          lower.includes("regional") ||
          lower.includes("play! pokémon")
        ? ("event-announcement" as const)
        : lower.includes("trading card game") || lower.includes("tcg")
          ? ("set-reveal" as const)
          : ("news" as const);

    items.push({
      category,
      imageUrl,
      publishedAt: normalizeDate(dateStr),
      summary: summary || title,
      title,
      url,
    });
  });

  return items;
}
