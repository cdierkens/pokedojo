import type { Pipeline, PipelineSink } from "../types.js";

import { glossaryExtractionPass } from "./pass-extraction.js";

/** Create glossary refiner pipeline with an optional sink */
export function makeGlossaryRefinerPipeline(sink?: PipelineSink): Pipeline {
  return {
    description: "Extract and refine TCG glossary terms from ingested corpus",
    inputQuery: (params) => ({
      excludeContentTypes: ["card", "deck_list", "tournament_result", "meta_snapshot"],
      limit: typeof params.limit === "number" ? params.limit : 50,
      since: typeof params.since === "string" ? params.since : undefined,
    }),
    name: "glossary-refiner",
    passes: [glossaryExtractionPass],
    schedule: null, // Manual-only for now
    sink,
  };
}

/** Pipeline without sink (for CLI / testing) */
export const glossaryRefinerPipeline: Pipeline = makeGlossaryRefinerPipeline();
