/**
 * TCGPlayer Infinite article scraper — pure functions for discovery and content extraction.
 *
 * Discovery: Parse article listing HTML (post-browser fetch) via cheerio.
 * Extraction: Parse article page HTML to extract body text (post-browser fetch).
 *
 * TCGPlayer Infinite is a SPA — both require BrowserScraper at the call-site.
 */
import * as cheerio from "cheerio";

// --- Types ---

export interface DiscoveredArticle {
  readonly author: string | undefined;
  readonly category: "meta-analysis" | "news" | "strategy";
  readonly publishedAt: string;
  readonly slug: string;
  readonly title: string;
  readonly url: string;
  readonly uuid: string;
}

export interface ExtractedArticle {
  readonly author: string | undefined;
  readonly bodyText: string;
  readonly wordCount: number;
}

// --- Constants ---

const BASE_URL = "https://infinite.tcgplayer.com";

/** Title patterns indicating price/product articles to skip */
const SKIP_TITLE_PATTERNS: readonly RegExp[] = [
  /price\s+spike/i,
  /most\s+expensive/i,
  /market\s+watch/i,
  /price\s+guide/i,
  /sealed\s+product/i,
  /invest/i,
];

// --- Public API ---

/**
 * Extract article body text from a TCGPlayer Infinite article page.
 */
export function extractArticleBody(html: string): ExtractedArticle {
  const $ = cheerio.load(html);

  // Remove non-content elements
  $("nav, header, footer, aside, script, style, .sidebar, .comments, .ad, [class*=social], [class*=related], [class*=newsletter]").remove();

  // Extract author from byline
  const authorEl = $("[class*=author], [class*=byline]").first();
  const author = authorEl.text().replace(/^\s*by\s*/i, "").trim() || undefined;

  // Get article body — try specific selectors first, fall back to main
  const contentEl = $("article, [class*=article-body], [class*=article-content], [class*=post-content]").first();
  const rawText = contentEl.length > 0
    ? contentEl.text()
    : $("main").first().text() || $("body").text();

  // Clean up whitespace
  const bodyText = rawText
    .replace(/\s+/g, " ")
    .trim();

  const wordCount = bodyText.split(/\s+/).filter(Boolean).length;

  return { author, bodyText, wordCount };
}

/**
 * Parse article listing HTML from TCGPlayer Infinite /pokemon/articles.
 * Extracts article links, titles, authors, dates.
 * Filters out non-Pokemon and price/product content.
 *
 * Listing page links use `/content/article/{Slug}/{uuid}/`
 * but actual article URLs are `/article/{Slug}/{uuid}/`
 */
export function parseArticleListing(html: string, maxResults = 15): DiscoveredArticle[] {
  const $ = cheerio.load(html);
  const articles: DiscoveredArticle[] = [];
  const seen = new Set<string>();

  $("a[href*='/content/article/']").each((_, el) => {
    if (articles.length >= maxResults) return;

    const $el = $(el);
    const href = $el.attr("href") ?? "";

    // Extract slug and UUID from href: /content/article/{Slug}/{uuid}/
    const match = /\/content\/article\/([^/]+)\/([^/]+)/.exec(href);
    if (!match) return;

    const [, slug, uuid] = match;
    if (seen.has(uuid)) return;
    seen.add(uuid);

    // Parse text content from the card
    const text = $el.text().trim();
    const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);

    // Need at least a title
    if (lines.length < 1) return;

    // Find the title — typically the most prominent text
    const title = findTitle(lines);
    if (!title || title.length < 5) return;

    // Skip price/product articles
    if (SKIP_TITLE_PATTERNS.some((p) => p.test(title))) return;

    // Extract author and date from card text
    const { author, publishedAt } = parseCardMeta(lines);

    // Determine category from title/content heuristics
    const category = categorize(title);

    // Transform URL: /content/article/... → /article/...
    const url = `${BASE_URL}/article/${slug}/${uuid}/`;

    articles.push({
      author,
      category,
      publishedAt,
      slug,
      title,
      url,
      uuid,
    });
  });

  return articles;
}

// --- Internal ---

/** Categorize article based on title heuristics */
function categorize(title: string): "meta-analysis" | "news" | "strategy" {
  const lower = title.toLowerCase();
  if (lower.includes("meta") || lower.includes("tier list") || lower.includes("ranking")) return "meta-analysis";
  if (lower.includes("deck") || lower.includes("guide") || lower.includes("how to") || lower.includes("strategy")) return "strategy";
  return "news";
}

/** Find the most likely title from card text lines */
function findTitle(lines: string[]): string | undefined {
  // Title is usually the longest line in the first few, or a line > 20 chars
  for (const line of lines.slice(0, 5)) {
    if (line.length >= 20 && !line.includes("·") && !/^\d/.test(line)) {
      return line;
    }
  }
  // Fallback: first line that's not super short
  return lines.find((l) => l.length >= 10);
}

/** Extract author and publish date from card metadata lines */
function parseCardMeta(lines: string[]): { author: string | undefined; publishedAt: string } {
  let author: string | undefined;
  let publishedAt = new Date().toISOString().slice(0, 10);

  // Look for date patterns: "Jun 5, 2026" or "June 5, 2026"
  const datePattern = /([A-Z][a-z]{2,8}\s+\d{1,2},?\s+\d{4})/;

  for (let i = 0; i < lines.length; i++) {
    const dateMatch = datePattern.exec(lines[i]);
    if (dateMatch) {
      const parsed = new Date(dateMatch[1]);
      if (!isNaN(parsed.getTime())) {
        publishedAt = parsed.toISOString().slice(0, 10);
      }
      // Author is often the line before the date or containing "by"
      if (i > 0) {
        const prev = lines[i - 1];
        if (prev.length > 2 && prev.length < 40 && !datePattern.test(prev)) {
          author = prev.replace(/^\s*by\s*/i, "").trim();
        }
      }
      break;
    }
  }

  // Fallback: look for "by Author Name" pattern
  if (!author) {
    for (const line of lines) {
      const byMatch = /^by\s+(.+)/i.exec(line);
      if (byMatch) {
        author = byMatch[1].trim();
        break;
      }
    }
  }

  return { author, publishedAt };
}
