/**
 * pokemoncard.io article scraper — pure functions for discovery and content extraction.
 *
 * Discovery: Parse article listing HTML (post-browser fetch) via cheerio.
 * Extraction: Parse article page HTML to extract body text (post-browser fetch).
 *
 * Both require BrowserScraper at the call-site due to Cloudflare protection.
 */
import * as cheerio from "cheerio";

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

/** Categories to skip (not relevant to competitive Pokemon TCG) */
const SKIP_CATEGORIES = new Set([
  "site news",
  "product",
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
 * Parse article listing HTML from pokemoncard.io/articles.
 * Extracts article cards with category, title, author, date, and URL.
 * Filters out non-TCG categories.
 */
export function parseArticleListing(html: string, maxResults: number = 12): DiscoveredArticle[] {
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

    articles.push({
      author: parsed.author,
      category,
      publishedAt: parsed.publishedAt,
      slug,
      title: parsed.title,
      url: href.startsWith("http") ? href : `https://pokemoncard.io/article/${slug}`,
    });
  });

  return articles;
}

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
function parseCardText(text: string): {
  author: string | undefined;
  category: string;
  publishedAt: string;
  title: string;
} | undefined {
  // Split by newlines, filter empty
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);

  if (lines.length < 3) return undefined;

  const category = lines[0];
  const title = lines[1];

  // Find date — look for "Mon DD, YYYY" or "Mon YYYY" pattern
  const datePattern = /([A-Z][a-z]{2}\s+\d{1,2},?\s+\d{4})/;
  let publishedAt = new Date().toISOString().slice(0, 10);
  let author: string | undefined;

  for (let i = 2; i < lines.length; i++) {
    const dateMatch = datePattern.exec(lines[i]);
    if (dateMatch) {
      const parsed = new Date(dateMatch[1]);
      if (!isNaN(parsed.getTime())) {
        publishedAt = parsed.toISOString().slice(0, 10);
      }
      // Author is typically just before the "·" separator
      if (i >= 3 && lines[i - 1] === "·" && i >= 4) {
        author = lines[i - 2];
      } else if (i >= 2 && lines[i - 1] !== "·") {
        // Sometimes author is on the line before date with "·" between
        const prevLine = lines[i - 1];
        if (prevLine === "·" && i >= 3) {
          author = lines[i - 2];
        }
      }
      break;
    }
  }

  // If we didn't find author via date, look for line before "·"
  if (!author) {
    const dotIndex = lines.indexOf("·");
    if (dotIndex > 2) {
      author = lines[dotIndex - 1];
    }
  }

  if (!title || title.length < 5) return undefined;

  return { author, category, publishedAt, title };
}
