/**
 * CLI script to run glossary definition improvement (Pass 2).
 *
 * Reads eligible extracted terms from Firestore, uses Gemini to generate
 * improved multi-context definitions, and promotes them to "draft" confidence.
 *
 * Usage:
 *   npx tsx src/scripts/run-glossary-define.ts [--limit N] [--min-freq N] [--min-sources N] [--dry-run]
 *
 * Options:
 *   --limit N         Process at most N terms (default: 20)
 *   --min-freq N      Minimum frequency threshold (default: 2)
 *   --min-sources N   Minimum distinct sources threshold (default: 1)
 *   --dry-run         Show what would be defined but don't write to Firestore
 */
import { GlossaryQueries, GlossaryQueriesLive } from "@pokedojo/db";
import { Effect, Layer, Logger, LogLevel } from "effect";

import { FirestoreClientLive } from "../firestore-client.js";
import { GeminiService, GeminiServiceLive } from "../summarize/gemini.js";
import { executeDefinitionPass, filterEligibleTerms } from "../transform/glossary-refiner/pass-definition.js";
import { publishDefinedTerms } from "../transform/glossary-refiner/publish.js";

// --- Parse CLI args ---
const args = process.argv.slice(2);
const limitFlag = args.indexOf("--limit");
const limit = limitFlag >= 0 ? Number(args[limitFlag + 1]) : 20;
const minFreqFlag = args.indexOf("--min-freq");
const minFrequency = minFreqFlag >= 0 ? Number(args[minFreqFlag + 1]) : 2;
const minSourcesFlag = args.indexOf("--min-sources");
const minSources = minSourcesFlag >= 0 ? Number(args[minSourcesFlag + 1]) : 1;
const dryRun = args.includes("--dry-run");

// --- Build Layers ---
const Layers = GlossaryQueriesLive.pipe(
  Layer.provide(FirestoreClientLive),
);

const GeminiLayer = GeminiServiceLive;

// --- Main ---
const program = Effect.gen(function* () {
  yield* Effect.logInfo(
    `📖 Glossary Define — ${dryRun ? "DRY RUN" : "LIVE"} (limit=${limit}, minFreq=${minFrequency}, minSources=${minSources})`,
  );

  // 1. Load all terms from Firestore
  const glossary = yield* GlossaryQueries;
  const allTerms = yield* glossary.list({});
  yield* Effect.logInfo(`📦 Loaded ${allTerms.length} terms from Firestore`);

  // 2. Filter to eligible candidates
  const eligible = filterEligibleTerms(allTerms, { minFrequency, minSources });
  yield* Effect.logInfo(`🎯 ${eligible.length} terms eligible for definition improvement`);

  if (eligible.length === 0) {
    yield* Effect.logWarning("No eligible terms found. Try lowering thresholds or running extraction first.");
    return;
  }

  // 3. Limit batch size
  const batch = eligible.slice(0, limit);
  yield* Effect.logInfo(`📝 Processing ${batch.length} terms:`);
  for (const term of batch) {
    yield* Effect.logInfo(`   • ${term.name} (freq=${term.frequency}, contexts=${term.usageContexts.length})`);
  }

  // 4. Run definition pass
  const gemini = yield* GeminiService;
  const ctx = {
    llm: gemini,
    runId: `glossary-define:${Date.now()}`,
  };

  yield* Effect.logInfo("🤖 Running LLM definition improvement...");
  const results = yield* executeDefinitionPass(batch, ctx);
  yield* Effect.logInfo(`✨ Generated ${results.length} improved definitions`);

  // 5. Show results
  for (const result of results) {
    yield* Effect.logInfo(`   • ${result.termId}: "${result.definition.slice(0, 100)}..."`);
    if (result.relatedTerms.length > 0) {
      yield* Effect.logInfo(`     related: ${result.relatedTerms.join(", ")}`);
    }
  }

  // 6. Publish (or skip in dry-run)
  if (dryRun) {
    yield* Effect.logInfo("\n🚫 DRY RUN — skipping Firestore write");
    yield* Effect.logInfo(`   Would promote ${results.length} terms to draft`);
  } else {
    yield* Effect.logInfo("\n💾 Publishing to Firestore...");
    const count = yield* publishDefinedTerms(results, batch, glossary);
    yield* Effect.logInfo(`✅ Promoted ${count} terms to draft confidence`);
  }

  yield* Effect.logInfo("\n🎉 Done!");
});

// --- Run ---
Effect.runPromise(
  program.pipe(
    Effect.provide(Layers),
    Effect.provide(GeminiLayer),
    Effect.provide(Logger.pretty),
    Logger.withMinimumLogLevel(LogLevel.Debug),
    Effect.tapErrorCause((cause) =>
      Effect.sync(() => {
        process.stderr.write(`\n❌ Definition pass failed:\n${cause}\n`);
      }),
    ),
  ),
).then(
  () => process.exit(0),
  (err) => {
    process.stderr.write(`\n❌ Unhandled: ${String(err)}\n`);
    process.exit(1);
  },
);
