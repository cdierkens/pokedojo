import type { Pipeline, PipelineSink } from "../types.js";

import { filterWeightPass } from "./pass-filter-weight.js";
import { groupVariantPass } from "./pass-group-variant.js";
import { createArchetypeProfilerSink } from "./sink.js";

export function makeArchetypeProfilerPipeline(sink?: PipelineSink): Pipeline {
  return {
    description: "Compute archetype profiles from tournament decklists grouped by variant",
    inputQuery: (params) => ({
      contentType: "deck_list",
      limit: typeof params.limit === "number" ? params.limit : 10000,
      since: typeof params.since === "string" ? params.since : undefined,
      source: "limitless",
    }),
    name: "archetype-profiler",
    passes: [filterWeightPass, groupVariantPass],
    schedule: "0 6 * * 0",
    sink,
  };
}

export const archetypeProfilerPipeline: Pipeline = makeArchetypeProfilerPipeline();

export function createArchetypeProfilerPipelineWithSink(db: FirebaseFirestore.Firestore): Pipeline {
  return makeArchetypeProfilerPipeline(createArchetypeProfilerSink(db));
}
