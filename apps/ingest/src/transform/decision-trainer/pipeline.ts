import type { Pipeline, PipelineSink } from "../types.js";

import { annotationPass } from "./pass-annotation.js";
import { extractionPass } from "./pass-extraction.js";
import { proReplayPass } from "./pass-pro-replay.js";

/** Create decision trainer pipeline with an optional sink */
export function makeDecisionTrainerPipeline(sink?: PipelineSink): Pipeline {
  return {
    description: "Generate game scenarios from pro VOD transcripts",
    inputQuery: (params) => ({
      contentType: "vod_transcript",
      metadataFilters: [{ field: "duration_seconds", op: "lt" as const, value: 3600 }],
      since: typeof params.since === "string" ? params.since : undefined,
      source: "youtube",
    }),
    name: "decision-trainer",
    passes: [extractionPass, annotationPass, proReplayPass],
    schedule: "0 9 * * *", // Daily 9am UTC
    sink,
  };
}

/** Pipeline without sink (for CLI / testing) */
export const decisionTrainerPipeline: Pipeline = makeDecisionTrainerPipeline();
