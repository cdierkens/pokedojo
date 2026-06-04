/**
 * Firestore client layer for the ops CLI.
 * Uses Application Default Credentials (ADC) — works with:
 *   - `gcloud auth application-default login` (local dev)
 *   - Service account (Cloud Run / CI)
 */
import { RunTracker, RunTrackerLive } from "@pokedojo/ingest-framework/src/run-tracker.js";
import { getDb } from "@pokedojo/db";
import { Layer } from "effect";

// Lazy init — Firestore connection is only created when the layer is actually used
export const RunTrackerLayer = Layer.suspend(() => RunTrackerLive({ db: getDb() }));

export { RunTracker };
