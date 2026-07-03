/**
 * Pokemon.com news scraper — parses the redesigned /us/news and /us/features pages.
 *
 * This module handles HTML parsing only (no network calls).
 * The BrowserScraper service handles fetching the page with WAF bypass.
 *
 * Site redesign (2026-06): Pokemon.com moved to a React SPA with CSS modules.
 * Old URLs (/us/pokemon-news/, /us/strategy/) redirect to /us/news and /us/features.
 * Article DOM changed from .news-list to article.tile_Tile elements.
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

/** News listing page — general Pokemon news, includes TCG announcements */
export const POKEMON_NEWS_URL = "https://www.pokemon.com/us/news";
/** Features/strategy page — deck lists, strategy guides, art spotlights */
export const POKEMON_FEATURES_URL = "https://www.pokemon.com/us/features";

// Legacy exports (kept for compatibility with existing references)
export const POKEMON_TCG_NEWS_URL = POKEMON_NEWS_URL;
export const POKEMON_STRATEGY_URL = POKEMON_FEATURES_URL;

/** All discovery URLs for the pokemon-news source */
export const POKEMON_DISCOVERY_URLS = [
  POKEMON_NEWS_URL,
  POKEMON_FEATURES_URL,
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

/** Categorize based on pillar label, title keywords, and URL path */
export function inferCategory(title: string, pillar: string, url?: string): string {
  const lower = `${title} ${pillar}`.toLowerCase();

  // Strategy/features articles from /us/features/ path
  if (url?.includes("/features/")) return "strategy";

  // Play Pokemon articles (rules, bans, events)
  if (url?.includes("/play-pokemon/")) return "rules-update";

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
  if (lower.includes("trading card game") || lower.includes("tcg") || lower.includes("deck")) {
    return "tcg-news";
  }
  return "news";
}

/**
 * Parse the Pokemon.com /us/news or /us/features listing page HTML into articles.
 *
 * Page structure (as of 2026-07, React SPA with CSS modules):
 *   article.tile_Tile__* or article.promo-row_PromoRow__*
 *     div.tile_TileMedia__* > img[alt, src]
 *     div.tile_TileBody__*
 *       li.pillar-label_PillarLabel__* > span (category e.g. "Trading Card Game")
 *       a[href] (article link with title text)
 *       p (description)
 *       (date is embedded in text as "Month DD, YYYY")
 */
export function parseNewsPage(html: string): PokemonComArticle[] {
  const $ = cheerio.load(html);
  const items: PokemonComArticle[] = [];
  const seen = new Set<string>();

  $("article").each((_, el) => {
    const $article = $(el);

    // Find the primary link
    const $link = $article.find("a[href]").first();
    const href = $link.attr("href");
    if (!href) return;

    // Accept article links (news, features, play-pokemon)
    if (
      !href.includes("/us/news/") &&
      !href.includes("/us/features/") &&
      !href.includes("/us/play-pokemon/")
    ) return;

    const url = href.startsWith("http")
      ? href
      : `https://www.pokemon.com${href}`;

    // Deduplicate (same article can appear in hero + list)
    if (seen.has(url)) return;
    seen.add(url);

    // Title: link text or img alt
    const $img = $article.find("img").first();
    const linkText = $link.text().trim();
    const imgAlt = $img.attr("alt")?.trim() ?? "";
    const title = linkText || imgAlt;
    if (!title) return;

    // Pillar/category label
    const pillar = $article.find("[class*='pillar-label'] span").first().text().trim();

    // Description: first <p> that isn't just the date
    let summary = "";
    $article.find("p").each((_, pEl) => {
      const pText = $(pEl).text().trim();
      if (pText && !DATE_PATTERN.test(pText) && pText !== title) {
        summary = pText;
        return false; // break
      }
    });

    // Date: extract from article text
    const articleText = $article.text();
    const dateMatch = articleText.match(DATE_PATTERN);
    const dateStr = dateMatch ? dateMatch[0] : "";

    // Image
    const imgSrc = $img.attr("src");
    const imageUrl = imgSrc?.startsWith("http") ? imgSrc : undefined;

    const slug = extractSlug(url);
    const category = inferCategory(title, pillar, url);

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

const DATE_PATTERN = /(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2},\s+\d{4}/;

/** Convert date strings like "May 22, 2026" to ISO 8601 (YYYY-MM-DD) */
function normalizeDate(dateStr: string): string {
  if (!dateStr) return new Date().toISOString().slice(0, 10);
  const parsed = Date.parse(dateStr);
  if (Number.isNaN(parsed)) return new Date().toISOString().slice(0, 10);
  return new Date(parsed).toISOString().slice(0, 10);
}
