import type { Pipeline } from "../types.js";

import { annotationPass } from "./pass-annotation.js";
import { extractionPass } from "./pass-extraction.js";
import { proReplayPass } from "./pass-pro-replay.js";

/** Decision Trainer pipeline — 3 passes: extraction → annotation → pro-replay */
export const decisionTrainerPipeline: Pipeline = {
  description: "Generate game scenarios from pro VOD transcripts",
  inputQuery: (params) => ({
    contentType: "vod_transcript",
    since: typeof params.since === "string" ? params.since : undefined,
    source: "youtube",
  }),
  name: "decision-trainer",
  passes: [extractionPass, annotationPass, proReplayPass],
  schedule: "0 6 * * 1", // Monday 6am — after weekend tournaments
};
