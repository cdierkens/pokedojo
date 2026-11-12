/**
 * TCGplayer Content article scraper — pure functions for discovery and content extraction.
 *
 * Discovery: Parse article listing HTML (post-browser fetch) via cheerio.
 * Extraction: Parse article page HTML to extract body text (post-browser fetch).
 *
 * TCGplayer Content is a SPA — both require BrowserScraper at the call-site.
 */
import * as cheerio from "cheerio";

// --- Types ---

export interface DiscoveredArticle {
  readonly author: string | undefined;
  readonly category: "meta-analysis" | "news" | "strategy";
  readonly publishedAt: string | undefined;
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

/** Card container the listing source waits for and the parser walks. */
export const CARD_CONTAINER_SELECTOR = "[data-testid='GridCard__GridArticleCard']";

/** Article link inside a card; the legacy test id is kept for older captures. */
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
 * Extract article body text from a TCGplayer Content article page.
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

  // Card containers are the SPA's contract; nested anchors are common, and
  // metadata is not always a descendant of the clickable link.
  const cardEls = $(CARD_CONTAINER_SELECTOR).toArray();

  for (const cardEl of cardEls) {
    if (articles.length >= maxResults) break;

    const $card = $(cardEl);
    // A card can hold more than one router link; the article link is the one
    // whose href matches the content route.
    const href = $card.find(CARD_LINK_SELECTOR).toArray()
      .map((linkEl) => $(linkEl).attr("href") ?? "")
      .find((candidate) => candidate.includes("/content/article/"));
    if (href === undefined) continue;

    // Extract slug and UUID from href: /content/article/{Slug}/{uuid}/
    const match = /\/content\/article\/([^/]+)\/([^/]+)/.exec(href);
    if (!match) continue;

    const [, slug, uuid] = match;
    if (seen.has(uuid)) continue;
    seen.add(uuid);

    // Extract structured data using data-testid selectors
    const title = $card.find("[data-testid='GridCard__GridArticleCard__title']").first().text().trim()
      || $card.find("[data-testid*=title]").first().text().trim()
      || $card.find("h2, h3").first().text().trim();
    if (!title || title.length < 5) continue;

    // Skip price/product articles
    if (SKIP_TITLE_PATTERNS.some((p) => p.test(title))) continue;

    const $author = $card.find("[data-testid='GridCard__GridArticleCard__author']").first();
    let author = $author.text().trim();
    if (author.length === 0) {
      // Nested anchors make the parser move the author name beside the marker.
      const $martechAuthor = $author.closest(".martech-author");
      author = $martechAuthor.find(".author-name").first().text().trim();
      if (author.length === 0) {
        // Read the container without the date sibling, which otherwise leaks
        // into the author ("Natalie MillarNov 11, 2026").
        const $container = $martechAuthor.length > 0 ? $martechAuthor : $author.parent();
        const $withoutDate = $container.clone();
        $withoutDate.find("[data-testid*='date'], time").remove();
        author = $withoutDate.text().trim();
      }
    }
    if (author.length === 0) {
      author = $card.find("[data-testid*=author]").first().text().trim();
    }

    const dateText = $card.find("[data-testid='GridCard__GridArticleCard__date']").first().text().trim()
      || $card.find("[data-testid*=date]").first().text().trim()
      || $card.find("time").first().text().trim();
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

/**
 * Parse a date string like "Jun 4, 2026" into YYYY-MM-DD.
 *
 * The listing prints bare calendar dates with no zone. Parsing them as UTC
 * keeps the result independent of the runner's timezone; parsing them as local
 * midnight shifted the day west of UTC. Returns `undefined` rather than
 * inventing today's date, which would change the row's `published_at` on
 * every run.
 */
function parseDateText(text: string): string | undefined {
  const datePattern = /([A-Z][a-z]{2,8}\s+\d{1,2},?\s+\d{4})/;
  const match = datePattern.exec(text);
  if (!match) return undefined;
  const parsed = new Date(`${match[1]} UTC`);
  if (isNaN(parsed.getTime())) return undefined;
  return parsed.toISOString().slice(0, 10);
}
