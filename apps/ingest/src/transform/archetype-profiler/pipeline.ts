/**
 * Archetype Profiler pipeline definition.
 *
 * Input: deck_list items from Limitless (BQ)
 * Passes: filter-weight → cluster → llm-label
 * Output: ArchetypeProfile[] → Firestore `archetype_profiles` collection
 */
import type { Pipeline, PipelineSink } from "../types.js";

import { clusterPass } from "./pass-cluster.js";
import { filterWeightPass } from "./pass-filter-weight.js";
import { llmLabelPass } from "./pass-llm-label.js";
import { createArchetypeProfilerSink } from "./sink.js";

/** Create archetype profiler pipeline with an optional sink */
export function makeArchetypeProfilerPipeline(sink?: PipelineSink): Pipeline {
  return {
    description: "Compute archetype-aware card cluster profiles from tournament decklists",
    inputQuery: (params) => ({
      contentType: "deck_list",
      limit: typeof params.limit === "number" ? params.limit : 10000,
      since: typeof params.since === "string" ? params.since : undefined,
      source: "limitless",
    }),
    name: "archetype-profiler",
    passes: [filterWeightPass, clusterPass, llmLabelPass],
    schedule: "0 6 * * 0", // Sundays 6am UTC
    sink,
  };
}

/** Pipeline without sink (for CLI / testing) */
export const archetypeProfilerPipeline: Pipeline = makeArchetypeProfilerPipeline();

/** Create pipeline with Firestore sink wired in */
export function createArchetypeProfilerPipelineWithSink(db: FirebaseFirestore.Firestore): Pipeline {
  return makeArchetypeProfilerPipeline(createArchetypeProfilerSink(db));
}
