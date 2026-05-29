/**
 * PipelineRegistry — resolves pipeline names to their distributed configurations.
 *
 * Each registered pipeline defines:
 * - Pass configurations (name, outputTable, isFinal)
 * - Input query for sourcing items from BQ
 * - References to Pass implementations for execution
 */
import type { Effect as EffectNS } from "effect";

import {
  type DistributedPipeline,
  PipelineNotRegisteredError,
  type PipelinePassConfig,
} from "@pokedojo/ingest-framework";
import { Context, Effect } from "effect";

import type { GeminiServiceApi } from "../summarize/gemini.js";
import type { Pass } from "../transform/types.js";

// ---------------------------------------------------------------------------
// Service Interface
// ---------------------------------------------------------------------------

/** Hook that resolves shared context (decklists + cache) before pipeline passes execute */
export interface ContextGroundingHook {
  /** Clean up the Vertex AI context cache after the run completes */
  readonly cleanup: (cacheName: string) => Effect.Effect<void, Error>;
  /** Parse title, fetch decklists, create cache. Returns the cache name. */
  readonly resolve: (opts: {
    readonly displayName: string;
    readonly itemId: string;
    readonly llm: GeminiServiceApi;
    readonly title: string;
  }) => Effect.Effect<string, Error>;
}

export interface PipelineRegistry {
  /** Get a pipeline by name, or fail with PipelineNotRegisteredError */
  readonly resolve: (
    name: string,
  ) => EffectNS.Effect<ResolvedPipeline, PipelineNotRegisteredError>;
}

/** Resolved pipeline with both config and executable pass implementations */
export interface ResolvedPipeline {
  readonly config: DistributedPipeline;
  /**
   * Optional context grounding hook — runs once per pipeline run before any pass.
   * Parses player/event info from the raw item title, fetches authoritative
   * card data, and creates a Vertex AI context cache. If configured, it acts
   * as a hard gate: failure to resolve context aborts the pipeline.
   */
  readonly contextGrounding?: ContextGroundingHook;
  /**
   * Flag from registration indicating this pipeline needs context grounding.
   * The worker uses this to construct the hook from the Effect context at runtime.
   */
  readonly needsContextGrounding?: boolean;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  readonly passes: readonly Pass<any, any>[];
  /** Optional: called after the final pass to publish outputs (e.g. to scenarios collection) */
  readonly publish?: (outputs: readonly unknown[]) => Effect.Effect<void, Error>;
}

export const PipelineRegistry =
  Context.GenericTag<PipelineRegistry>("@pokedojo/PipelineRegistry");

// ---------------------------------------------------------------------------
// Static Registry (register pipelines at startup)
// ---------------------------------------------------------------------------

interface PipelineRegistration {
  readonly config: DistributedPipeline;
  /** If true, the pipeline worker will construct a ContextGroundingHook from the Effect context */
  readonly needsContextGrounding?: boolean;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  readonly passes: readonly Pass<any, any>[];
  readonly publish?: (outputs: readonly unknown[]) => Effect.Effect<void, Error>;
}

const registrations = new Map<string, PipelineRegistration>();

/** Register a pipeline for distributed execution (call at module load) */
export const registerPipeline = (registration: PipelineRegistration): void => {
  registrations.set(registration.config.name, registration);
};

/** Create a PipelineRegistry that reads from the static registrations map */
export const makePipelineRegistry = (): PipelineRegistry =>
  PipelineRegistry.of({
    resolve: (name) =>
      Effect.gen(function* () {
        const registration = registrations.get(name);
        if (!registration) {
          return yield* Effect.fail(
            new PipelineNotRegisteredError({ pipeline: name }),
          );
        }
        return {
          config: registration.config,
          needsContextGrounding: registration.needsContextGrounding,
          passes: registration.passes,
          publish: registration.publish,
        };
      }),
  });

// ---------------------------------------------------------------------------
// Decision Trainer Registration
// ---------------------------------------------------------------------------

import { getDb, SCENARIOS_COLLECTION } from "@pokedojo/db";

import { annotationPass } from "../transform/decision-trainer/pass-annotation.js";
import { extractionPass } from "../transform/decision-trainer/pass-extraction.js";
import { proReplayPass } from "../transform/decision-trainer/pass-pro-replay.js";

const decisionTrainerPassConfigs: readonly PipelinePassConfig[] = [
  { isFinal: false, name: "extraction", outputTable: "dt_extraction" },
  { isFinal: false, name: "annotation", outputTable: "dt_annotation" },
  { isFinal: true, name: "pro-replay", outputTable: "dt_pro_replay" },
];

/**
 * Publish pro-replay scenarios to the `scenarios` Firestore collection with status: 'draft'.
 * Each scenario is keyed by its slug for idempotent upserts.
 */
const publishScenarios = (outputs: readonly unknown[]): Effect.Effect<void, Error> =>
  Effect.tryPromise({
    catch: (err) => new Error(`Failed to publish scenarios: ${String(err)}`),
    try: async () => {
      const db = getDb();
      const batch = db.batch();
      for (const output of outputs) {
        if (typeof output !== "object" || output === null) continue;
        const record = Object.fromEntries(Object.entries(output));
        const slug = typeof record.slug === "string" ? record.slug : "";
        if (!slug) continue;
        const docRef = db.collection(SCENARIOS_COLLECTION).doc(slug);
        batch.set(docRef, { ...record, environment: "dev", status: "draft" }, { merge: true });
      }
      await batch.commit();
    },
  });

registerPipeline({
  config: {
    description: "Generate game scenarios from pro VOD transcripts",
    inputQuery: (params) => ({
      contentType: "vod_transcript",
      limit: typeof params.limit === "number" ? params.limit : undefined,
      metadataFilters: [{ field: "duration_seconds", op: "lt", value: 3600 }],
      since: typeof params.since === "string" ? params.since : undefined,
      source: "youtube",
    }),
    name: "decision-trainer",
    passes: decisionTrainerPassConfigs,
  },
  needsContextGrounding: true,
  passes: [extractionPass, annotationPass, proReplayPass],
  publish: publishScenarios,
});
