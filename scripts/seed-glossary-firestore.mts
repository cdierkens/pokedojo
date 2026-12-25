#!/usr/bin/env npx tsx
/**
 * Reconciles the Firestore glossary collection with the curated local sources:
 * 1. tcg-glossary.ts (hardcoded) → confidence: "curated"
 * 2. Hand-written MDX → confidence: "curated", contentMode: "mdxOverlay"
 * 3. Generated MDX → confidence: "extracted"
 *
 * Removes stale curated/verified docs and explicitly retired ids while
 * preserving hidden extracted and draft docs that were not retired.
 *
 * Usage:
 *   pnpm tsx scripts/seed-glossary-firestore.mts [--dry-run]
 *
 * Expects GOOGLE_APPLICATION_CREDENTIALS or gcloud auth in environment.
 */
import { GlossaryQueries, GlossaryQueriesLive } from "@pokedojo/db";
import { Effect, Logger, LogLevel } from "effect";

import { buildSeedDocs, planGlossarySync } from "./lib/glossary-seed.ts";

const dryRun = process.argv.includes("--dry-run");

const program = Effect.gen(function* () {
  const glossary = yield* GlossaryQueries;
  const existing = yield* glossary.list({});
  const seedDocs = buildSeedDocs();
  const plan = planGlossarySync(existing, seedDocs);

  yield* Effect.logInfo(
    `Glossary sync: ${plan.upserts.length} upserts, ${plan.deletes.length} deletes, ${existing.length} existing`,
  );

  if (plan.deletes.length > 0) {
    yield* Effect.logInfo(`Stale ids to delete: ${plan.deletes.join(", ")}`);
  }

  if (dryRun) {
    yield* Effect.logInfo("Dry run, no Firestore writes");
    return;
  }

  const upserted = yield* glossary.batchUpsert([...plan.upserts]);
  const deleted = yield* glossary.deleteMany(plan.deletes);
  yield* Effect.logInfo(`Wrote ${upserted} glossary docs and deleted ${deleted}`);
});

Effect.runPromise(
  program.pipe(
    Effect.provide(GlossaryQueriesLive),
    Effect.provide(Logger.pretty),
    Logger.withMinimumLogLevel(LogLevel.Info),
  ),
).then(
  () => process.exit(0),
  (err) => {
    process.stderr.write(`Glossary sync failed: ${String(err)}\n`);
    process.exit(1);
  },
);
