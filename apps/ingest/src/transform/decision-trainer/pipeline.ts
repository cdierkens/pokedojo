import type { Pipeline } from "../types.js";

import { annotationPass } from "./pass-annotation.js";
import { extractionPass } from "./pass-extraction.js";

/** Decision Trainer pipeline — Pass 1 (extraction) + Pass 2 (annotation) */
export const decisionTrainerPipeline: Pipeline = {
  inputQuery: (params) => ({
    contentType: "vod_transcript",
    since: typeof params.since === "string" ? params.since : undefined,
    source: "youtube",
  }),
  name: "decision-trainer",
  passes: [extractionPass, annotationPass],
  schedule: "0 6 * * 1", // Monday 6am — after weekend tournaments
};
