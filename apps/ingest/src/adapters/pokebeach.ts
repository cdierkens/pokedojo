/**
 * PokéBeach adapter — scrapes news articles, set reveals, and competitive content.
 *
 * PokéBeach serves full HTML without WAF protection — no browser context needed.
 * Direct HTTP fetch with cheerio parsing.
 */
import { Effect, Schema } from "effect";

import type { EnrichedNewsletterItem } from "./newsletter-item.js";

import { parseArticleListing, POKEBEACH_HOME } from "../pokebeach/scraper.js";

// --- Errors ---

export class PokeBeachFetchError extends Schema.TaggedError<PokeBeachFetchError>()(
  "PokeBeachFetchError",
  { message: Schema.String, statusCode: Schema.Number },
) {}

export class PokeBeachParseError extends Schema.TaggedError<PokeBeachParseError>()(
  "PokeBeachParseError",
  { message: Schema.String },
) {}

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
    Effect.flatMap((html) =>
      Effect.try({
        catch: (e) =>
          new PokeBeachParseError({
            message: `Failed to parse PokéBeach HTML: ${String(e)}`,
          }),
        try: () =>
          parseArticleListing(html, Number.POSITIVE_INFINITY)
            .flatMap((article): EnrichedNewsletterItem[] => {
              if (article.publishedAt === undefined) return [];
              return [{
                category: article.category,
                publishedAt: article.publishedAt,
                source: "pokebeach",
                sourceItemId: article.slug,
                summary: article.title,
                title: article.title,
                url: article.url,
              }];
            })
            .slice(0, maxResults),
      }),
    ),
  );
};
