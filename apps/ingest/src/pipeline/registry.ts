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

import type { Pass } from "../transform/types.js";

// ---------------------------------------------------------------------------
// Service Interface
// ---------------------------------------------------------------------------

export interface PipelineRegistry {
  /** Get a pipeline by name, or fail with PipelineNotRegisteredError */
  readonly resolve: (
    name: string,
  ) => EffectNS.Effect<ResolvedPipeline, PipelineNotRegisteredError>;
}

/** Resolved pipeline with both config and executable pass implementations */
export interface ResolvedPipeline {
  readonly config: DistributedPipeline;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  readonly passes: readonly Pass<any, any>[];
}

export const PipelineRegistry =
  Context.GenericTag<PipelineRegistry>("@pokedojo/PipelineRegistry");

// ---------------------------------------------------------------------------
// Static Registry (register pipelines at startup)
// ---------------------------------------------------------------------------

interface PipelineRegistration {
  readonly config: DistributedPipeline;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  readonly passes: readonly Pass<any, any>[];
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
        return { config: registration.config, passes: registration.passes };
      }),
  });

// ---------------------------------------------------------------------------
// Decision Trainer Registration
// ---------------------------------------------------------------------------

import { annotationPass } from "../transform/decision-trainer/pass-annotation.js";
import { extractionPass } from "../transform/decision-trainer/pass-extraction.js";
import { proReplayPass } from "../transform/decision-trainer/pass-pro-replay.js";

const decisionTrainerPassConfigs: readonly PipelinePassConfig[] = [
  { isFinal: false, name: "extraction", outputTable: "dt_extraction" },
  { isFinal: false, name: "annotation", outputTable: "dt_annotation" },
  { isFinal: true, name: "pro-replay", outputTable: "dt_pro_replay" },
];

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
  passes: [extractionPass, annotationPass, proReplayPass],
});
