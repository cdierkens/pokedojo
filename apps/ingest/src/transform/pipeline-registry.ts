/**
 * Pipeline registry — maps pipeline names to their definitions.
 *
 * All pipelines register here so the CLI and scheduler can discover them.
 */
import { Effect } from "effect";

import type { Pipeline } from "./types.js";

import { decisionTrainerPipeline } from "./decision-trainer/pipeline.js";
import { PipelineNotFoundError } from "./errors.js";

// ---------------------------------------------------------------------------
// Registry
// ---------------------------------------------------------------------------

const pipelines = new Map<string, Pipeline>([
  [decisionTrainerPipeline.name, decisionTrainerPipeline],
  // Newsletter pipeline will be added here after migration
]);

/** Get a pipeline by name, or return a PipelineNotFoundError Effect */
export function getPipeline(name: string) {
  const pipeline = pipelines.get(name);
  if (!pipeline) {
    return Effect.fail(new PipelineNotFoundError({ pipeline: name }));
  }
  return Effect.succeed(pipeline);
}

/** List all registered pipelines */
export function listPipelines(): readonly Pipeline[] {
  return [...pipelines.values()];
}

/** Register a pipeline dynamically (used for testing or plugin systems) */
export function registerPipeline(pipeline: Pipeline): void {
  const mutable: Map<string, Pipeline> = pipelines;
  mutable.set(pipeline.name, pipeline);
}
