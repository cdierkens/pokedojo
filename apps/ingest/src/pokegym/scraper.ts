/**
 * PokeGym RSS scraper — pure functions for discovery and content extraction.
 *
 * pokegym.net is a WordPress site whose RSS feed embeds the full post HTML in
 * `<content:encoded>`. RSS-only ingest is possible (no follow-up page fetch),
 * which keeps this source cheap and avoids the browser-scraper queue.
 */
import * as cheerio from "cheerio";

// --- Types ---

export type ArticleCategory =
  | "community"
  | "event-announcement"
  | "meta-analysis"
  | "news"
  | "rules-update"
  | "set-reveal"
  | "strategy"
  | "tournament-results";

export interface DiscoveredArticle {
  readonly author: string | undefined;
  readonly bodyHtml: string;
  readonly category: ArticleCategory;
  readonly publishedAt: string;
  readonly slug: string;
  readonly tags: readonly string[];
  readonly title: string;
  readonly url: string;
}

export interface ExtractedArticle {
  readonly bodyText: string;
  readonly wordCount: number;
}

// --- Constants ---

const POKEGYM_FEED = "https://pokegym.net/feed/";
const USER_AGENT = "Mozilla/5.0 (compatible; PokeDojo/1.0; +https://pokemon.dierkens.dev)";

// --- Public API ---

/**
 * Discover articles from the PokeGym RSS feed.
 * Returns empty array on non-200 response (caller should log).
 */
export async function discoverArticles(
  options?: { maxResults?: number },
): Promise<{ articles: DiscoveredArticle[]; statusCode: number }> {
  const maxResults = options?.maxResults ?? 20;

  const res = await fetch(POKEGYM_FEED, {
    headers: { "User-Agent": USER_AGENT },
  });

  if (!res.ok) {
    return { articles: [], statusCode: res.status };
  }

  const xml = await res.text();
  return { articles: parseRssFeed(xml, maxResults), statusCode: 200 };
}

/**
 * Extract clean body text from the RSS `<content:encoded>` HTML payload.
 */
export function extractArticleBody(html: string): ExtractedArticle {
  const $ = cheerio.load(html);

  // Strip WordPress-added noise (share widgets, related posts, etc.)
  $("script, style, .sharedaddy, .jp-relatedposts, .wp-block-embed").remove();

  // Ensure block-level elements produce word gaps when flattened to text
  $("p, li, h1, h2, h3, h4, h5, h6, blockquote, br, div, td, tr").append(" ");

  const bodyText = $.root()
    .text()
    .replace(/\s+/g, " ")
    .trim();

  const wordCount = bodyText.split(/\s+/).filter(Boolean).length;

  return { bodyText, wordCount };
}

/**
 * Infer article category from title + RSS categories.
 * Prefers explicit signals ("FAQ", "ruling") over generic news.
 */
export function inferCategory(title: string, rssCategories: readonly string[]): ArticleCategory {
  const haystack = [title, ...rssCategories].join(" ").toLowerCase();

  if (/\b(faqs?|rulings?|errata|erratum|clarification)\b/.test(haystack)) return "rules-update";
  if (/\btournament|worlds|regional|internationals?\b/.test(haystack)) return "tournament-results";
  if (/\breveal|new cards?|set list\b/.test(haystack)) return "set-reveal";
  if (/\bdeck|strategy|meta\b/.test(haystack)) return "strategy";
  if (/\bevent|prerelease|convention|announced\b/.test(haystack)) return "event-announcement";
  return "news";
}

// --- Internal ---

// Article URL pattern: pokegym.net/YYYY/MM/DD/slug/
const ARTICLE_URL_RE = /pokegym\.net\/(\d{4})\/(\d{2})\/(\d{2})\/([\w-]+)/;

/**
 * Parse an RSS 2.0 feed and return discovered articles.
 * Exported for testing with fixtures.
 */
export function parseRssFeed(xml: string, maxResults: number): DiscoveredArticle[] {
  const $ = cheerio.load(xml, { xmlMode: true });
  const articles: DiscoveredArticle[] = [];
  const seen = new Set<string>();

  $("item").each((_, el) => {
    if (articles.length >= maxResults) return;

    const $item = $(el);
    const title = $item.find("title").first().text().trim();
    const link = $item.find("link").first().text().trim();
    if (!title || !link) return;

    const match = ARTICLE_URL_RE.exec(link);
    if (!match) return;

    const slug = match[4];
    if (seen.has(slug)) return;
    seen.add(slug);

    const pubDateRaw = $item.find("pubDate").first().text().trim();
    const publishedAt = pubDateRaw
      ? new Date(pubDateRaw).toISOString().slice(0, 10)
      : `${match[1]}-${match[2]}-${match[3]}`;

    const author = $item.find("dc\\:creator, creator").first().text().trim() || undefined;

    const rssCategories: string[] = [];
    $item.find("category").each((_i, cat) => {
      const value = $(cat).text().trim();
      if (value) rssCategories.push(value);
    });

    const bodyHtml = $item.find("content\\:encoded, encoded").first().text();

    articles.push({
      author,
      bodyHtml,
      category: inferCategory(title, rssCategories),
      publishedAt,
      slug,
      tags: rssCategories,
      title,
      url: link,
    });
  });

  return articles;
}
