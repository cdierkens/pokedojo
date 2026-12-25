#!/usr/bin/env npx tsx
/**
 * Verifies the live Firestore glossary against the committed cleanup manifest.
 *
 * Usage:
 *   pnpm tsx scripts/verify-glossary-firestore.mts
 *   pnpm tsx scripts/verify-glossary-firestore.mts --restore-metadata
 *
 * --restore-metadata writes only the preserved pipeline metadata fields
 * (createdAt, lastRefinedAt, frequency, sourceRefs, usageContexts) for shared
 * curated docs, then verifies the collection.
 */
import {
  FirestoreClient,
  FirestoreClientLive,
  firestoreDatabaseId,
  firestoreProjectId,
  GlossaryQueries,
  GlossaryQueriesLive,
} from "@pokedojo/db";
import { Effect, Layer, Logger, LogLevel } from "effect";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

import {
  decodeGlossarySyncManifest,
  formatVerificationErrors,
  GlossaryVerificationError,
  metadataRestorePayload,
  selectRestorableMetadata,
  validateManifestTarget,
  verifyGlossaryState,
} from "./lib/glossary-firestore-verify.ts";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(SCRIPT_DIR, "..");
const MANIFEST_PATH = path.join(ROOT_DIR, "docs/reports/glossary-cleanup-firestore-sync.json");
const RESTORE_BATCH_LIMIT = 500;

const restoreMetadata = process.argv.includes("--restore-metadata");
const allowTargetMismatch = process.argv.includes("--allow-target-mismatch");

const program = Effect.gen(function* () {
  const rawManifest: unknown = yield* Effect.try({
    catch: (err) => new Error(`Failed to read manifest: ${String(err)}`),
    try: () => JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8")),
  });
  const manifest = yield* decodeGlossarySyncManifest(rawManifest);
  const targetProject = firestoreProjectId();
  const targetDatabase = firestoreDatabaseId();
  yield* Effect.logInfo(`Target: project=${targetProject}, database=${targetDatabase}`);
  const targetErrors = validateManifestTarget({
    allowMismatch: allowTargetMismatch,
    database: targetDatabase,
    manifest,
    project: targetProject,
  });
  if (targetErrors.length > 0) {
    return yield* Effect.fail(new GlossaryVerificationError({ errors: targetErrors }));
  }
  if (allowTargetMismatch) {
    yield* Effect.logWarning("Target mismatch override enabled");
  }
  const glossary = yield* GlossaryQueries;

  if (restoreMetadata) {
    const existingDocs = yield* glossary.list({});
    const restorable = selectRestorableMetadata(existingDocs, manifest);
    const db = (yield* FirestoreClient).db;

    for (let i = 0; i < restorable.length; i += RESTORE_BATCH_LIMIT) {
      const chunk = restorable.slice(i, i + RESTORE_BATCH_LIMIT);
      const batch = db.batch();
      for (const entry of chunk) {
        batch.set(
          db.collection("glossary").doc(entry.id),
          metadataRestorePayload(entry),
          { merge: true },
        );
      }
      yield* Effect.tryPromise({
        catch: (err) => new Error(`Metadata restore batch failed: ${String(err)}`),
        try: () => batch.commit(),
      });
    }
    yield* Effect.logInfo(`Restored metadata fields for ${restorable.length} curated docs`);
  }

  const docs = yield* glossary.list({});
  const summaries = yield* glossary.listSummaries();
  const result = verifyGlossaryState({ docs, manifest, summaries });

  yield* Effect.logInfo(
    `Glossary verification: total=${result.metrics.total}, curated=${result.metrics.curated}, extracted=${result.metrics.extracted}, drafts=${result.metrics.drafts}, sharedMetadataChecked=${result.metrics.sharedMetadataChecked}`,
  );

  if (result.errors.length > 0) {
    return yield* Effect.fail(new GlossaryVerificationError({ errors: result.errors }));
  }

  yield* Effect.logInfo("Glossary verification passed");
});

const Layers = Layer.mergeAll(GlossaryQueriesLive, FirestoreClientLive);

const programWithReporting = program.pipe(
  Effect.catchAll((err) =>
    Effect.sync(() => {
      if (err instanceof GlossaryVerificationError) {
        process.stderr.write(`Glossary verification failed:\n${formatVerificationErrors(err.errors)}\n`);
      } else {
        process.stderr.write(`Glossary verification failed: ${String(err)}\n`);
      }
      process.exitCode = 1;
    }),
  ),
);

Effect.runPromise(
  programWithReporting.pipe(
    Effect.provide(Layers),
    Effect.provide(Logger.pretty),
    Logger.withMinimumLogLevel(LogLevel.Info),
  ),
).then(
  () => process.exit(process.exitCode ?? 0),
  (err) => {
    process.stderr.write(`Glossary verification failed: ${String(err)}\n`);
    process.exit(1);
  },
);
