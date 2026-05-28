import type { Pipeline } from "../types.js";

import { annotationPass } from "./pass-annotation.js";
import { extractionPass } from "./pass-extraction.js";
import { scenarioPass } from "./pass-scenario.js";

/** Decision Trainer pipeline — 3 passes: extraction → annotation → scenario */
export const decisionTrainerPipeline: Pipeline = {
  inputQuery: (params) => ({
    contentType: "vod_transcript",
    since: typeof params.since === "string" ? params.since : undefined,
    source: "youtube",
  }),
  name: "decision-trainer",
  passes: [extractionPass, annotationPass, scenarioPass],
  schedule: "0 6 * * 1", // Monday 6am — after weekend tournaments
};
