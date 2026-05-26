/**
 * PokéBeach adapter — scrapes news articles, set reveals, and competitive content.
 *
 * PokéBeach serves full HTML without WAF protection — no browser context needed.
 * Direct HTTP fetch with cheerio parsing.
 */
import * as cheerio from "cheerio";
import { Effect, Schema } from "effect";

import type { EnrichedNewsletterItem, NewsletterItem } from "./newsletter-item.js";

// --- Errors ---

export class PokeBeachFetchError extends Schema.TaggedError<PokeBeachFetchError>()(
  "PokeBeachFetchError",
  { message: Schema.String, statusCode: Schema.Number },
) {}

export class PokeBeachParseError extends Schema.TaggedError<PokeBeachParseError>()(
  "PokeBeachParseError",
  { message: Schema.String },
) {}

// --- URLs ---

const POKEBEACH_HOME = "https://www.pokebeach.com/";

// --- Public API ---

/**
 * Scrape latest PokéBeach articles from the homepage.
 * No browser context required — plain HTTP.
 */
export const scrapeLatestArticles = (options?: {
  maxResults?: number;
}): Effect.Effect<
  EnrichedNewsletterItem[],
  PokeBeachFetchError | PokeBeachParseError
> => {
  const maxResults = options?.maxResults ?? 15;

  return Effect.tryPromise({
    catch: (e) => {
      const status = e instanceof Error && e.message.startsWith("HTTP ")
        ? Number(e.message.slice(5))
        : 0;
      return new PokeBeachFetchError({
        message: `Failed to fetch PokéBeach: ${String(e)}`,
        statusCode: status,
      });
    },
    try: () =>
      fetch(POKEBEACH_HOME).then((r) => {
        if (!r.ok) {
          return Promise.reject(new Error(`HTTP ${r.status}`));
        }
        return r.text();
      }),
  }).pipe(
    Effect.flatMap((html) => parseArticleListing(html, maxResults)),
  );
};

// --- Internal ---

function inferCategory(title: string): NewsletterItem["category"] {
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

function parseArticleListing(
  html: string,
  maxResults: number,
): Effect.Effect<EnrichedNewsletterItem[], PokeBeachParseError> {
  return Effect.try({
    catch: (e) =>
      new PokeBeachParseError({
        message: `Failed to parse PokéBeach HTML: ${String(e)}`,
      }),
    try: () => {
      const $ = cheerio.load(html);
      const items: EnrichedNewsletterItem[] = [];
      const seen = new Set<string>();

      // PokéBeach article links follow pattern: pokebeach.com/YYYY/MM/slug
      $('a[href*="pokebeach.com/202"]').each((_, el) => {
        if (items.length >= maxResults) return;

        const $el = $(el);
        const href = $el.attr("href") ?? "";
        const text = $el.text().trim();

        // Skip non-article links (comments, categories, short text)
        if (!(/pokebeach\.com\/202\d\/\d{2}\/[\w-]+/.exec(href))) return;
        if (href.includes("#")) return;
        if (text.length < 15) return;
        if (seen.has(href)) return;
        seen.add(href);

        // Extract date from URL path: /2026/05/slug
        const dateMatch = /\/(\d{4})\/(\d{2})\//.exec(href);
        const publishedAt = dateMatch
          ? `${dateMatch[1]}-${dateMatch[2]}-01`
          : new Date().toISOString().split("T")[0] ?? "";

        // Extract slug from URL for sourceItemId
        const slugMatch = /\/\d{4}\/\d{2}\/([\w-]+)/.exec(href);
        const sourceItemId = slugMatch?.[1] ?? href;

        const category = inferCategory(text);

        items.push({
          category,
          publishedAt,
          source: "pokebeach",
          sourceItemId,
          summary: text,
          title: text,
          url: href,
        });
      });

      return items;
    },
  });
}
