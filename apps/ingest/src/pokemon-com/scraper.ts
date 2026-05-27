/**
 * Pokemon.com news scraper — parses the /us/pokemon-news/ listing page.
 *
 * This module handles HTML parsing only (no network calls).
 * The BrowserScraper service handles fetching the page with WAF bypass.
 */
import * as cheerio from "cheerio";

// --- Types ---

export interface PokemonComArticle {
  readonly category: string;
  readonly imageUrl: string | undefined;
  readonly publishedAt: string;
  readonly slug: string;
  readonly summary: string;
  readonly title: string;
  readonly url: string;
}

// --- Constants ---

export const POKEMON_NEWS_URL = "https://www.pokemon.com/us/pokemon-news/";
export const POKEMON_TCG_NEWS_URL =
  "https://www.pokemon.com/us/pokemon-news?articleTopic=trading-card-game";
export const POKEMON_STRATEGY_URL =
  "https://www.pokemon.com/us/strategy?articleType=strategy&articleTopic=trading-card-game";

/** All discovery URLs for the pokemon-news source */
export const POKEMON_DISCOVERY_URLS = [
  POKEMON_NEWS_URL,
  POKEMON_STRATEGY_URL,
] as const;

// --- Public API ---

/** Extract a URL path slug for use as sourceItemId */
export function extractSlug(url: string): string {
  if (!URL.canParse(url)) return url;
  const u = new URL(url);
  const segments = u.pathname.split("/").filter(Boolean);
  return segments[segments.length - 1] ?? u.pathname;
}

// --- Helpers ---

/** Categorize based on tags and title keywords */
export function inferCategory(title: string, tags: string, url?: string): string {
  const lower = `${title} ${tags}`.toLowerCase();

  // Strategy articles from /us/strategy/ path
  if (url?.includes("/strategy/")) return "strategy";

  if (lower.includes("rule") || lower.includes("ban") || lower.includes("regulation")) {
    return "rules-update";
  }
  if (
    lower.includes("championship") ||
    lower.includes("tournament") ||
    lower.includes("regional") ||
    lower.includes("play! pokémon") ||
    lower.includes("worlds")
  ) {
    return "event-announcement";
  }
  if (lower.includes("revealed") || lower.includes("expansion") || lower.includes("new set")) {
    return "set-reveal";
  }
  return "news";
}

/**
 * Parse the Pokemon.com /us/pokemon-news/ listing page HTML into articles.
 *
 * Page structure (as of 2026-05):
 *   div.news-list > div.clear > ul > li > a[href] > div.content-block > div.news-article
 *     img[alt]
 *     div.news-wrapper > div.date-and-tags > p.date + p.tags
 *                       > h3 (title)
 *                       > p.hidden-mobile (description)
 */
export function parseNewsPage(html: string): PokemonComArticle[] {
  const $ = cheerio.load(html);
  const items: PokemonComArticle[] = [];
  const seen = new Set<string>();

  // Both .news-list and .news-list-featured use the same article structure
  $(".news-list li > a, .news-list-featured li > a").each((_, el) => {
    const $a = $(el);
    const href = $a.attr("href");
    // Accept /pokemon-news/ and /strategy/ article links
    if (!href?.includes("/pokemon-news/") && !href?.includes("/strategy/")) return;
    // Skip filter/category links (they have query params but no slug path)
    if (href.includes("articleType=") || href.includes("articleTopic=")) return;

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

    const slug = extractSlug(url);
    const category = inferCategory(title, tags, url);

    items.push({
      category,
      imageUrl,
      publishedAt: normalizeDate(dateStr),
      slug,
      summary: summary || title,
      title,
      url,
    });
  });

  return items;
}

/** Convert date strings like "May 22, 2026" to ISO 8601 (YYYY-MM-DD) */
function normalizeDate(dateStr: string): string {
  if (!dateStr) return new Date().toISOString().slice(0, 10);
  const parsed = Date.parse(dateStr);
  if (Number.isNaN(parsed)) return new Date().toISOString().slice(0, 10);
  return new Date(parsed).toISOString().slice(0, 10);
}
