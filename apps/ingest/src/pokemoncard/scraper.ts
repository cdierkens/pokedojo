/**
 * pokemoncard.io article scraper — pure functions for discovery and content extraction.
 *
 * Discovery: Parse article listing HTML (post-browser fetch) via cheerio.
 * Extraction: Parse article page HTML to extract body text (post-browser fetch).
 *
 * Both require BrowserScraper at the call-site due to Cloudflare protection.
 */
import * as cheerio from "cheerio";

import { parseListingDate } from "../article-date.js";

// --- Types ---

export type ArticleCategory =
  | "event-announcement"
  | "meta-analysis"
  | "news"
  | "set-reveal"
  | "strategy"
  | "tournament-results";

export interface DiscoveredArticle {
  readonly author: string | undefined;
  readonly category: ArticleCategory;
  readonly publishedAt: string | undefined;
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

/** Categories to skip (not relevant to competitive Pokemon TCG) */
const SKIP_CATEGORIES = new Set([
  "product",
  "site news",
  "tcg live",
  "tcg live - guide",
  "video game",
]);

// --- Category Mapping ---

const CATEGORY_MAP: Record<string, ArticleCategory> = {
  "article": "strategy",
  "card reveal": "set-reveal",
  "event": "event-announcement",
  "meta report": "meta-analysis",
  "meta snapshot": "meta-analysis",
  "news": "news",
  "tournament result": "tournament-results",
};

// --- Public API ---

/**
 * Extract article body text from a pokemoncard.io article page HTML.
 * Strips navigation, sidebar, footer — returns clean text content.
 */
export function extractArticleBody(html: string): ExtractedArticle {
  const $ = cheerio.load(html);

  // Remove non-content elements
  $("nav, header, footer, aside, script, style, .sidebar, .comments, .ad, .social-share, .related-posts").remove();

  // Extract author
  const authorEl = $(".author, [class*=author]").first();
  const author = authorEl.text().trim() || undefined;

  // Get article body content
  const contentEl = $("article, .article-body, .article-content, [class*=content]").first();
  const rawText = contentEl.length > 0
    ? contentEl.text()
    : $("main, .main").first().text() || $("body").text();

  // Clean up whitespace
  const bodyText = rawText
    .replace(/\s+/g, " ")
    .trim();

  const wordCount = bodyText.split(/\s+/).filter(Boolean).length;

  return { author, bodyText, wordCount };
}

/**
 * Map a site category string to a BQ CategoryLiteral.
 */
export function mapCategory(siteCategory: string): ArticleCategory {
  const normalized = siteCategory.toLowerCase().trim();
  return CATEGORY_MAP[normalized] ?? "news";
}

/**
 * Parse article listing HTML from pokemoncard.io/articles.
 * Extracts article cards with category, title, author, date, and URL.
 * Filters out non-TCG categories.
 */
export function parseArticleListing(html: string, maxResults = 12): DiscoveredArticle[] {
  const $ = cheerio.load(html);
  const articles: DiscoveredArticle[] = [];
  const seen = new Set<string>();

  $('a[href*="/article/"]').each((_, el) => {
    if (articles.length >= maxResults) return;

    const $el = $(el);
    const href = $el.attr("href") ?? "";

    // Skip non-article links (search page, etc.)
    if (href.includes("/article-search")) return;

    // Extract slug from URL
    const slug = extractSlug(href);
    if (!slug) return;
    if (seen.has(slug)) return;
    seen.add(slug);

    // Parse card text: "Category\nTitle\nSnippet\nAuthor\n·\nDate\nViewCount"
    const text = $el.text().trim();
    const parsed = parseCardText(text);
    if (!parsed) return;

    // Skip non-TCG categories
    if (SKIP_CATEGORIES.has(parsed.category.toLowerCase())) return;

    const category = mapCategory(parsed.category);
    const timeElement = $el.find("time").first();
    const timePublishedAt = timeElement.length > 0
      ? parseListingDate(timeElement.attr("datetime") ?? "") ?? parseListingDate(timeElement.text())
      : undefined;

    articles.push({
      author: parsed.author,
      category,
      publishedAt: timePublishedAt ?? parsed.publishedAt,
      slug,
      title: parsed.title,
      url: href.startsWith("http") ? href : `https://pokemoncard.io/article/${slug}`,
    });
  });

  return articles;
}

// --- Internal ---

/**
 * Extract slug from a pokemoncard.io article URL.
 * e.g. "https://pokemoncard.io/article/pokemon-monthly-meta-report-may-2026" → "pokemon-monthly-meta-report-may-2026"
 */
function extractSlug(url: string): string | undefined {
  const match = /\/article\/([\w-]+)/.exec(url);
  return match?.[1];
}

/**
 * Parse the inner text of an article card element.
 * Format: "Category\nTitle\nSnippet\nAuthor\n·\nDate\nViewCount"
 */
function parseCardText(text: string): undefined | {
  author: string | undefined;
  category: string;
  publishedAt: string | undefined;
  title: string;
} {
  // Split by newlines, filter empty
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);

  if (lines.length < 3) return undefined;

  const category = lines[0];
  const title = lines[1];
  const separatorIndex = lines.indexOf("·");
  const author = separatorIndex > 2 ? lines[separatorIndex - 1] : undefined;
  const publishedAt = separatorIndex >= 0
    ? parseListingDate(lines[separatorIndex + 1] ?? "")
    : undefined;

  if (!title || title.length < 5) return undefined;

  return { author, category, publishedAt, title };
}
