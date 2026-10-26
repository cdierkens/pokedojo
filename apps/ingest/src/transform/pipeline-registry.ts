/**
 * Pipeline registry — maps pipeline names to their definitions.
 *
 * All pipelines register here so the CLI and scheduler can discover them.
 */
import { Effect } from "effect";

import type { Pipeline } from "./types.js";

import { archetypeProfilerPipeline } from "./archetype-profiler/pipeline.js";
import { decisionTrainerPipeline } from "./decision-trainer/pipeline.js";
import { PipelineNotFoundError } from "./errors.js";
import { formatWindowPipeline } from "./format-window/pipeline.js";
import { glossaryRefinerPipeline } from "./glossary-refiner/pipeline.js";
import { matchupBaselinePipeline } from "./matchup-baseline/pipeline.js";
import { newsletterPipeline } from "./newsletter/pipeline.js";

// ---------------------------------------------------------------------------
// Registry
// ---------------------------------------------------------------------------

const pipelines = new Map<string, Pipeline>([
  [archetypeProfilerPipeline.name, archetypeProfilerPipeline],
  [decisionTrainerPipeline.name, decisionTrainerPipeline],
  [formatWindowPipeline.name, formatWindowPipeline],
  [glossaryRefinerPipeline.name, glossaryRefinerPipeline],
  [matchupBaselinePipeline.name, matchupBaselinePipeline],
  [newsletterPipeline.name, newsletterPipeline],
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
