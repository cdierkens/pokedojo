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

const BASE_URL = "https://www.tcgplayer.com";

/** Listing card link; the legacy test id is kept for captured old pages. */
const CARD_LINK_SELECTOR =
  "[data-testid='OnEnterNavigateCard__BaseLink'], [data-testid='on-enter-navigate-card__base-link']";

/** Title patterns indicating price/product articles to skip */
const SKIP_TITLE_PATTERNS: readonly RegExp[] = [
  /price\s+spike/i,
  /price\s+drops?/i,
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

  // Extract author from the Content SPA bio, falling back to a byline
  const author =
    $("[data-testid='ArticlePageGrid__AuthorBioSmall__author-name']").first().text().trim() ||
    $("[class*=author], [class*=byline]").first().text().replace(/^\s*by\s*/i, "").trim() ||
    undefined;

  // Get article body — the SPA marks it explicitly; fall back to legacy heuristics
  const bodyEl = $("[data-testid='ArticlePageGrid__ArticleBody']").first();
  const contentEl = bodyEl.length > 0
    ? bodyEl
    : $("article, [class*=article-body], [class*=article-content], [class*=post-content]").first();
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
 * Parse article listing HTML from the TCGplayer Content SPA (/pokemon/articles).
 * Extracts article links, titles, authors, dates using data-testid selectors.
 * Filters out non-Pokemon and price/product content.
 *
 * Cards link to `/content/article/{Slug}/{uuid}/`, which is also the article URL.
 */
export function parseArticleListing(html: string, maxResults = 15): DiscoveredArticle[] {
  const $ = cheerio.load(html);
  const articles: DiscoveredArticle[] = [];
  const seen = new Set<string>();

  // Prefer card containers: nested anchors are common on the SPA, and card
  // metadata is not always a descendant of the clickable link.
  const cardEls = $("[data-testid='GridCard__GridArticleCard']").toArray();
  const scopes = cardEls.length > 0 ? cardEls : $(CARD_LINK_SELECTOR).toArray();

  for (const scopeEl of scopes) {
    if (articles.length >= maxResults) break;

    const $scope = $(scopeEl);
    const $link = cardEls.length > 0 ? $scope.find(CARD_LINK_SELECTOR).first() : $scope;
    const href = $link.attr("href") ?? "";

    // Extract slug and UUID from href: /content/article/{Slug}/{uuid}/
    const match = /\/content\/article\/([^/]+)\/([^/]+)/.exec(href);
    if (!match) continue;

    const [, slug, uuid] = match;
    if (seen.has(uuid)) continue;
    seen.add(uuid);

    // Card containers hold all metadata; captured legacy pages only have the
    // enclosing element around the link.
    const $card = cardEls.length > 0 ? $scope : $link.parent();

    // Extract structured data using data-testid selectors
    const title = $card.find("[data-testid='GridCard__GridArticleCard__title']").text().trim()
      || $card.find("[data-testid*=title]").text().trim()
      || $card.find("h1, h2, h3").text().trim();
    if (!title || title.length < 5) continue;

    // Skip price/product articles
    if (SKIP_TITLE_PATTERNS.some((p) => p.test(title))) continue;

    const $author = $card.find("[data-testid='GridCard__GridArticleCard__author']").first();
    const author = $author.text().trim()
      // Nested anchors make the parser move the author name beside the marker.
      || $author.closest(".martech-author").text().trim()
      || $author.parent().text().trim()
      || $card.find("[data-testid*=author]").text().trim()
      || undefined;
    const dateText = $card.find("[data-testid='GridCard__GridArticleCard__date']").text().trim()
      || $card.find("[data-testid*=date]").text().trim()
      || $card.find("time").text().trim();
    const publishedAt = parseDateText(dateText);

    // Determine category from title heuristics
    const category = categorize(title);

    const url = `${BASE_URL}/content/article/${slug}/${uuid}/`;

    articles.push({
      author,
      category,
      publishedAt,
      slug,
      title,
      url,
      uuid,
    });
  }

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

/** Parse a date string like "Jun 4, 2026" into YYYY-MM-DD */
function parseDateText(text: string): string {
  const datePattern = /([A-Z][a-z]{2,8}\s+\d{1,2},?\s+\d{4})/;
  const match = datePattern.exec(text);
  if (match) {
    const parsed = new Date(match[1]);
    if (!isNaN(parsed.getTime())) {
      return parsed.toISOString().slice(0, 10);
    }
  }
  return new Date().toISOString().slice(0, 10);
}
