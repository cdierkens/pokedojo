import { getDb } from "@pokedojo/db";
/**
 * Firestore client layer for the ops CLI.
 * Uses Application Default Credentials (ADC) — works with:
 *   - `gcloud auth application-default login` (local dev)
 *   - Service account (Cloud Run / CI)
 */
import { RunStoreLive, SourceMutexLive } from "@pokedojo/ingest-framework";
import { Layer } from "effect";

// Lazy init — Firestore connection is only created when the layer is actually used
export const RunTrackerLayer = Layer.suspend(() => {
  const client = { db: getDb() };
  return Layer.mergeAll(
    RunStoreLive(client),
    SourceMutexLive(client),
  );
});
