/**
 * Pokemon.com rules & resources page parser.
 *
 * Parses the /us/play-pokemon/about/tournaments-rules-and-resources page
 * to extract links to official PDFs and HTML documents (rulebook, errata,
 * banned list, tournament handbooks, etc.)
 *
 * This module handles HTML parsing only (no network calls).
 * The BrowserScraper service handles fetching the page with WAF bypass.
 */
import * as cheerio from "cheerio";

// --- Types ---

export type RulesCategory =
  | "banned-list"
  | "errata"
  | "general-policy"
  | "legality"
  | "rulebook"
  | "tournament-handbook";

export interface RulesResource {
  /** Document category for BQ classification */
  readonly category: RulesCategory;
  /** Whether this is a PDF download link */
  readonly isPdf: boolean;
  /** Section the resource was found under (e.g., "Pokémon TCG Rules & Resources") */
  readonly section: string;
  /** Stable identifier derived from URL path */
  readonly slug: string;
  /** Link title as displayed on the page */
  readonly title: string;
  /** Full URL to the resource (PDF or HTML page) */
  readonly url: string;
}

// --- Constants ---

export const RULES_RESOURCE_URL =
  "https://www.pokemon.com/us/play-pokemon/about/tournaments-rules-and-resources";

/** TCG-specific documents we want to ingest (filter by title keywords) */
const TCG_TITLE_PATTERNS: readonly { category: RulesCategory; pattern: RegExp }[] = [
  { category: "rulebook", pattern: /tcg rulebook/i },
  { category: "errata", pattern: /tcg errata/i },
  { category: "banned-list", pattern: /banned card list/i },
  { category: "legality", pattern: /promo card legality/i },
  { category: "tournament-handbook", pattern: /tcg tournament handbook/i },
  { category: "tournament-handbook", pattern: /tcg alternative play/i },
  { category: "tournament-handbook", pattern: /tournament rules handbook/i },
  { category: "tournament-handbook", pattern: /penalty guidelines/i },
  { category: "tournament-handbook", pattern: /league challenges.*cups.*prerelease/i },
  { category: "tournament-handbook", pattern: /store handbook/i },
  { category: "rulebook", pattern: /mega evolution.*rule changes/i },
  { category: "general-policy", pattern: /standards of conduct/i },
];

// --- Public API ---

/**
 * Parse the rules & resources page HTML to extract all document links.
 * Returns only TCG-relevant documents by default.
 */
export function parseRulesResourcePage(
  html: string,
  options?: { includeAll?: boolean },
): RulesResource[] {
  const $ = cheerio.load(html);
  const resources: RulesResource[] = [];

  // The page is organized in sections with headers (h2/h3) followed by lists of links
  let currentSection = "General";

  // Walk through the content looking for section headers and links
  const $content = $("main, .content-block, .page-content, article, body");
  
  $content.find("h2, h3, h4, a[href]").each((_, el) => {
    const $el = $(el);
    const tag = el.type === "tag" ? el.tagName.toLowerCase() : "";

    // Track section headers
    if (tag === "h2" || tag === "h3" || tag === "h4") {
      const text = $el.text().trim();
      if (text.length > 0) {
        currentSection = text;
      }
      return;
    }

    // Process links
    if (tag === "a") {
      const href = $el.attr("href");
      if (!href) return;

      const title = $el.text().trim();
      if (!title) return;

      // Resolve relative URLs
      const url = href.startsWith("http")
        ? href
        : `https://www.pokemon.com${href}`;

      const isPdf = url.toLowerCase().endsWith(".pdf") || href.includes("/media/");
      const slug = extractResourceSlug(url, title);

      // Classify the resource
      const category = classifyResource(title);

      // If includeAll is false (default), only include TCG-relevant docs
      if (!options?.includeAll && !category) return;

      resources.push({
        category: category ?? "general-policy",
        isPdf,
        section: currentSection,
        slug,
        title,
        url,
      });
    }
  });

  return deduplicateResources(resources);
}

// --- Helpers ---

/** Classify a resource title into a category, or null if not TCG-relevant */
function classifyResource(title: string): null | RulesCategory {
  for (const { category, pattern } of TCG_TITLE_PATTERNS) {
    if (pattern.test(title)) return category;
  }
  return null;
}

/** Remove duplicate resources (same URL) */
function deduplicateResources(resources: RulesResource[]): RulesResource[] {
  const seen = new Set<string>();
  return resources.filter((r) => {
    if (seen.has(r.url)) return false;
    seen.add(r.url);
    return true;
  });
}

/** Generate a stable slug from URL path or title */
function extractResourceSlug(url: string, title: string): string {
  if (!URL.canParse(url)) return slugify(title);
  const u = new URL(url);
  // For PDFs, use the filename without extension
  if (u.pathname.toLowerCase().endsWith(".pdf")) {
    const filename = u.pathname.split("/").pop() ?? "";
    return filename.replace(/\.pdf$/i, "").toLowerCase();
  }
  // For HTML pages, use the last path segment
  const segments = u.pathname.split("/").filter(Boolean);
  return segments[segments.length - 1] ?? slugify(title);
}

/** Simple slugify for titles */
function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}
