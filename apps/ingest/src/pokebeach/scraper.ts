/**
 * PokeBeach article scraper — pure functions for discovery and content extraction.
 *
 * Discovery: Fetch homepage HTML with User-Agent header, parse article links via cheerio.
 * Extraction: Parse article page HTML to extract body text (post-browser fetch).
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
  readonly category: ArticleCategory;
  readonly publishedAt: string;
  readonly slug: string;
  readonly title: string;
  readonly url: string;
}

export interface ExtractedArticle {
  readonly author: string | undefined;
  readonly bodyText: string;
  readonly wordCount: number;
}

// --- Constants ---

const POKEBEACH_HOME = "https://www.pokebeach.com/";
const USER_AGENT = "Mozilla/5.0 (compatible; PokeDojo/1.0; +https://pokemon.dierkens.dev)";

// Article URL pattern: pokebeach.com/YYYY/MM/slug
const ARTICLE_URL_RE = /pokebeach\.com\/(\d{4})\/(\d{2})\/([\w-]+)/;

// --- Public API ---

/**
 * Discover articles from the PokeBeach homepage.
 * Fetches HTML directly (homepage is not behind Cloudflare challenge).
 * Returns empty array on non-200 response (caller should log).
 */
export async function discoverArticles(
  options?: { maxResults?: number },
): Promise<{ articles: DiscoveredArticle[]; statusCode: number }> {
  const maxResults = options?.maxResults ?? 20;

  const res = await fetch(POKEBEACH_HOME, {
    headers: { "User-Agent": USER_AGENT },
  });

  if (!res.ok) {
    return { articles: [], statusCode: res.status };
  }

  const html = await res.text();
  return { articles: parseArticleListing(html, maxResults), statusCode: 200 };
}

/**
 * Extract article body text from a PokeBeach article page HTML.
 * Strips navigation, sidebar, footer, ads — returns clean text content.
 */
export function extractArticleBody(html: string): ExtractedArticle {
  const $ = cheerio.load(html);

  // Remove non-content elements
  $("nav, header, footer, aside, script, style, .sidebar, .comments, .ad, .advertisement, .social-share, .related-posts").remove();

  // Try to find the article content container
  const articleEl = $("article").first();
  const contentEl = articleEl.length > 0
    ? articleEl
    : $(".entry-content, .post-content, .article-content, .article-body, main").first();

  // Extract author from byline
  const authorEl = $(".author, .byline, [rel='author']").first();
  const rawAuthor = authorEl.text().trim();
  const author = rawAuthor
    ? rawAuthor.replace(/^by\s+/i, "")
    : undefined;

  // Get text from content area (or body as fallback)
  const rawText = contentEl.length > 0
    ? contentEl.text()
    : $("body").text();

  // Clean up whitespace: collapse multiple newlines/spaces
  const bodyText = rawText
    .replace(/\s+/g, " ")
    .trim();

  const wordCount = bodyText.split(/\s+/).filter(Boolean).length;

  return { author, bodyText, wordCount };
}

/**
 * Infer article category from title text.
 * Ported from adapters/pokebeach.ts.
 */
export function inferCategory(title: string): ArticleCategory {
  const lower = title.toLowerCase();

  if (lower.includes("reveal") || lower.includes("secret rare") || lower.includes("new cards")) {
    return "set-reveal";
  }
  if (lower.includes("tournament") || lower.includes("results") || lower.includes("recap")) {
    return "tournament-results";
  }
  if (lower.includes("meta") || lower.includes("deck") || lower.includes("strategy") || lower.includes("why ")) {
    return "strategy";
  }
  if (lower.includes("rule") || lower.includes("ban") || lower.includes("errata")) {
    return "rules-update";
  }
  if (lower.includes("event") || lower.includes("convention") || lower.includes("announced")) {
    return "event-announcement";
  }
  return "news";
}

// --- Internal ---

/**
 * Parse article links from PokeBeach homepage HTML.
 * Exported for testing with fixtures.
 */
export function parseArticleListing(html: string, maxResults: number): DiscoveredArticle[] {
  const $ = cheerio.load(html);
  const articles: DiscoveredArticle[] = [];
  const seen = new Set<string>();

  $('a[href*="pokebeach.com/202"]').each((_, el) => {
    if (articles.length >= maxResults) return;

    const $el = $(el);
    const href = $el.attr("href") ?? "";
    const text = $el.text().trim();

    const match = ARTICLE_URL_RE.exec(href);
    if (!match) return;
    if (href.includes("#")) return;
    if (text.length < 15) return;

    const slug = match[3];
    if (seen.has(slug)) return;
    seen.add(slug);

    const year = match[1];
    const month = match[2];
    const publishedAt = `${year}-${month}-01`;
    const category = inferCategory(text);

    articles.push({
      category,
      publishedAt,
      slug,
      title: text,
      url: href,
    });
  });

  return articles;
}
