/**
 * Newsletter summarization pipeline — orchestrates the 3-pass AI flow.
 *
 * Usage:
 *   pnpm summarize-newsletter       — summarize from previously collected items
 *   pnpm generate-newsletter         — collect + summarize in one shot
 *
 * Pipeline: collect → cluster → rank → write → print/save draft
 */
import { Data, Effect } from "effect";

import type { NewsletterItem } from "../adapters/newsletter-item.js";
import type { NewsletterEdition } from "./types.js";

import { clusterItems } from "./cluster.js";
import { GeminiApiError, GeminiAuthError, GeminiParseError, GeminiServiceLive } from "./gemini.js";
import { rankClusters } from "./rank.js";
import { writeEdition } from "./write.js";

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

export type SummarizeError =
  | GeminiApiError
  | GeminiAuthError
  | GeminiParseError
  | InsufficientItemsError;

export class InsufficientItemsError extends Data.TaggedError("InsufficientItemsError")<{
  readonly count: number;
}> {
  get message(): string {
    return `Not enough items to generate a newsletter (got ${this.count}, need at least 3)`;
  }
}

// ---------------------------------------------------------------------------
// Pipeline
// ---------------------------------------------------------------------------

/**
 * Run the full summarization pipeline on a set of collected items.
 * Returns a NewsletterEdition ready for human review.
 */
export const summarize = (
  items: NewsletterItem[],
): Effect.Effect<
  NewsletterEdition,
  SummarizeError,
  never
> =>
  Effect.gen(function* () {
    if (items.length < 3) {
      return yield* Effect.fail(new InsufficientItemsError({ count: items.length }));
    }

    console.log(`\n🤖 Summarizing ${items.length} items...\n`);

    // Pass 1: Cluster
    console.log("  📦 Pass 1/3: Clustering items by topic...");
    const clusters = yield* clusterItems(items);
    console.log(`     → ${clusters.length} clusters identified`);

    // Pass 2: Rank
    console.log("  🏅 Pass 2/3: Ranking stories...");
    const ranked = yield* rankClusters(clusters);
    console.log(`     → Top ${ranked.length} stories selected`);

    // Pass 3: Write
    console.log("  ✍️  Pass 3/3: Writing editorial blurbs...");
    const edition = yield* writeEdition(ranked, clusters, items);
    console.log(`     → Newsletter generated: "${edition.intro.slice(0, 60)}..."\n`);

    return edition;
  }).pipe(Effect.provide(GeminiServiceLive));

// ---------------------------------------------------------------------------
// CLI entrypoint
// ---------------------------------------------------------------------------

if (import.meta.url === `file://${process.argv[1]}`) {
  const { collectAll } = await import("../adapters/collect.js");

  const program = Effect.gen(function* () {
    // Step 1: Collect
    console.log("📰 Collecting newsletter items from all sources...");
    const items = yield* collectAll();
    console.log(`   Collected ${items.length} items`);

    // Step 2: Summarize
    const edition = yield* summarize(items);

    // Step 3: Print result
    printEdition(edition);

    return edition;
  });

  Effect.runPromise(program).catch((err) => {
    console.error("\n❌ Pipeline failed:", err);
    process.exit(1);
  });
}

// ---------------------------------------------------------------------------
// Pretty-print
// ---------------------------------------------------------------------------

function printEdition(edition: NewsletterEdition): void {
  console.log("═".repeat(60));
  console.log(`  📬 DOJO DISPATCH — ${edition.id}`);
  console.log("═".repeat(60));
  console.log(`\n${edition.intro}\n`);

  for (const section of edition.sections) {
    console.log(`${section.emoji} ${section.category.toUpperCase()}`);
    console.log("─".repeat(40));

    for (const story of section.stories) {
      console.log(`\n  ▸ ${story.headline}`);
      console.log(`    ${story.blurb}`);
      for (const src of story.sources) {
        console.log(`    🔗 ${src.label}: ${src.url}`);
      }
    }
    console.log();
  }

  console.log("═".repeat(60));
  console.log(`Generated: ${edition.generatedAt}`);
  console.log(`Sections: ${edition.sections.length} | Stories: ${edition.sections.reduce((n, s) => n + s.stories.length, 0)}`);
}
