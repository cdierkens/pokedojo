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
import type { CreatorAppearance } from "../editions/creator-history.js";
import type { NewsletterEdition } from "./types.js";

import { clusterItems } from "./cluster.js";
import { GeminiApiError, GeminiAuthError, GeminiParseError, GeminiServiceLive } from "./gemini.js";
import { rankClusters } from "./rank.js";
import { SourceMixError, writeEdition } from "./write.js";

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

export type SummarizeError =
  | GeminiApiError
  | GeminiAuthError
  | GeminiParseError
  | InsufficientItemsError
  | SourceMixError;

export interface SummarizeOptions {
  readonly creatorHistory?: readonly CreatorAppearance[];
}

// ---------------------------------------------------------------------------
// Pipeline
// ---------------------------------------------------------------------------

export class InsufficientItemsError extends Data.TaggedError("InsufficientItemsError")<{
  readonly count: number;
}> {
  get message(): string {
    return `Not enough items to generate a newsletter (got ${this.count}, need at least 3)`;
  }
}

/**
 * Run the full summarization pipeline on a set of collected items.
 * Returns a NewsletterEdition ready for human review.
 */
export const summarize = (
  items: NewsletterItem[],
  options?: SummarizeOptions,
): Effect.Effect<
  NewsletterEdition,
  SummarizeError,
  never
> => {
  if (items.length < 3) {
    return Effect.fail(new InsufficientItemsError({ count: items.length }));
  }

  return Effect.gen(function* () {
    yield* Effect.logInfo(`\n🤖 Summarizing ${items.length} items...\n`);

    // Pass 1: Cluster
    yield* Effect.logInfo("  📦 Pass 1/3: Clustering items by topic...");
    const clusters = yield* clusterItems(items);
    yield* Effect.logInfo(`     → ${clusters.length} clusters identified`);

    // Pass 2: Rank
    yield* Effect.logInfo("  🏅 Pass 2/3: Ranking stories...");
    const ranked = yield* rankClusters(clusters);
    yield* Effect.logInfo(`     → Top ${ranked.length} stories selected`);

    // Pass 3: Write
    yield* Effect.logInfo("  ✍️  Pass 3/3: Writing editorial blurbs...");
    const edition = yield* writeEdition(ranked, clusters, items, {
      creatorHistory: options?.creatorHistory,
    });
    yield* Effect.logInfo(
      `     → Newsletter generated: "${edition.intro.slice(0, 60)}..."\n`,
    );

    return edition;
  }).pipe(Effect.provide(GeminiServiceLive));
};

// ---------------------------------------------------------------------------
// CLI entrypoint
// ---------------------------------------------------------------------------

const writeStdout = (line = ""): void => {
  process.stdout.write(`${line}\n`);
};

if (import.meta.url === `file://${process.argv[1]}`) {
  const { collectAll } = await import("../adapters/collect.js");

  const program = Effect.gen(function* () {
    // Step 1: Collect
    yield* Effect.logInfo("📰 Collecting newsletter items from all sources...");
    const items = yield* collectAll();
    yield* Effect.logInfo(`   Collected ${items.length} items`);

    // Step 2: Summarize
    const edition = yield* summarize(items);

    // Step 3: Print result
    printEdition(edition);

    return edition;
  });

  Effect.runPromise(program).catch((err) => {
    process.stderr.write(`\n❌ Pipeline failed: ${String(err)}\n`);
    process.exit(1);
  });
}

// ---------------------------------------------------------------------------
// Pretty-print
// ---------------------------------------------------------------------------

function printEdition(edition: NewsletterEdition): void {
  writeStdout("═".repeat(60));
  writeStdout(`  📬 DOJO DISPATCH — ${edition.id}`);
  writeStdout("═".repeat(60));
  writeStdout(`\n${edition.intro}\n`);

  for (const section of edition.sections) {
    writeStdout(`${section.emoji} ${section.category.toUpperCase()}`);
    writeStdout("─".repeat(40));

    for (const story of section.stories) {
      writeStdout(`\n  ▸ ${story.headline}`);
      writeStdout(`    ${story.blurb}`);
      for (const src of story.sources) {
        writeStdout(`    🔗 ${src.label}: ${src.url}`);
      }
    }
    writeStdout();
  }

  writeStdout("═".repeat(60));
  writeStdout(`Generated: ${edition.generatedAt}`);
  writeStdout(
    `Sections: ${edition.sections.length} | Stories: ${edition.sections.reduce((n, s) => n + s.stories.length, 0)}`,
  );
}
