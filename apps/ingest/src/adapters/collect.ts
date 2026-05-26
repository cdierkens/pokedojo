/**
 * Unified newsletter item collection pipeline.
 *
 * Runs all adapters, deduplicates results, and returns a consolidated
 * list of NewsletterItems sorted by date (newest first).
 *
 * Usage:
 *   pnpm collect-newsletter
 */
import { Effect } from "effect";

import type { EnrichedNewsletterItem } from "./newsletter-item.js";

import { BrowserScraperLive } from "../browser-scrape.js";
import { deduplicateItems } from "./dedup.js";
import { scrapeCommunityMegaEvents, scrapeOfficialResults } from "./limitless.js";
import { scrapeLatestArticles } from "./pokebeach.js";
import { scrapeNews } from "./pokemon-com.js";
import { scrapeRedditPosts } from "./reddit.js";
import { scrapeYouTubeVideos } from "./youtube.js";

/**
 * Collect newsletter items from all sources.
 * Browser-dependent sources (Pokemon.com) gracefully degrade if their
 * context is missing — they log a warning and return empty.
 */
export const collectAll = (): Effect.Effect<EnrichedNewsletterItem[], never> =>
  Effect.gen(function* () {
    const results = yield* Effect.all(
      [
        // Official Play! Pokémon results (Regionals, ICs, Worlds, Special Events)
        scrapeOfficialResults().pipe(
          Effect.catchAll((e) =>
            Effect.logWarning(`[limitless/official] ${e._tag}: ${e.message}`).pipe(
              Effect.as([]),
            )
          ),
        ),

        // Large community events (300+ players, meta-relevant)
        scrapeCommunityMegaEvents().pipe(
          Effect.catchAll((e) =>
            Effect.logWarning(
              `[limitless/community] ${e._tag}: ${e.message}`,
            ).pipe(Effect.as([]))
          ),
        ),

        // Pokemon.com: requires browser context
        scrapeNews().pipe(
          Effect.provide(BrowserScraperLive),
          Effect.catchAll((e) => {
            const detail = "message" in e ? e.message
              : "reason" in e ? String(e.reason)
              : "site" in e ? `site=${e.site}`
              : String(e);
            return Effect.logWarning(`[pokemon.com] ${e._tag}: ${detail}`).pipe(
              Effect.as([]),
            );
          }),
        ),

        // PokéBeach: direct HTTP, no browser needed
        scrapeLatestArticles().pipe(
          Effect.catchAll((e) =>
            Effect.logWarning(`[pokebeach] ${e._tag}: ${e.message}`).pipe(
              Effect.as([]),
            )
          ),
        ),

        // Reddit r/pkmntcg: top posts from the past week
        scrapeRedditPosts().pipe(
          Effect.catchAll((e) =>
            Effect.logWarning(`[reddit] ${e._tag}: ${e.message}`).pipe(
              Effect.as([]),
            )
          ),
        ),

        // YouTube: competitive Pokémon TCG videos (requires ADC)
        scrapeYouTubeVideos().pipe(
          Effect.catchAll((e) =>
            Effect.logWarning(`[youtube] ${e._tag}: ${e.message}`).pipe(
              Effect.as([]),
            )
          ),
        ),
      ],
      { concurrency: 4 },
    );

    const allItems = results.flat();
    const deduped = deduplicateItems(allItems);

    // Sort newest first
    deduped.sort(
      (a, b) =>
        new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime(),
    );

    return deduped;
  });

const writeStdout = (line = ""): void => {
  process.stdout.write(`${line}\n`);
};

// --- CLI entrypoint ---
if (import.meta.url === `file://${process.argv[1]}`) {
  Effect.runPromise(collectAll()).then((items) => {
    writeStdout(`\n📰 Collected ${items.length} newsletter items:\n`);

    const byCategory = new Map<string, EnrichedNewsletterItem[]>();
    for (const item of items) {
      const list = byCategory.get(item.category) ?? [];
      list.push(item);
      byCategory.set(item.category, list);
    }

    for (const [category, categoryItems] of byCategory) {
      writeStdout(`── ${category} (${categoryItems.length}) ──`);
      for (const item of categoryItems.slice(0, 5)) {
        writeStdout(`  ${item.source} │ ${item.title.slice(0, 60)}`);
        writeStdout(`           │ ${item.url}`);
      }
      if (categoryItems.length > 5) {
        writeStdout(`  ... and ${categoryItems.length - 5} more`);
      }
      writeStdout();
    }
  });
}
