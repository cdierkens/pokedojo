import type { Pipeline } from "../types.js";

import { extractionPass } from "./pass-extraction.js";

/** Decision Trainer pipeline — currently Pass 1 only (passes 2 & 3 coming next) */
export const decisionTrainerPipeline: Pipeline = {
  inputQuery: (params) => ({
    contentType: "vod_transcript",
    since: typeof params.since === "string" ? params.since : undefined,
    source: "youtube",
  }),
  name: "decision-trainer",
  passes: [extractionPass],
  schedule: "0 6 * * 1", // Monday 6am — after weekend tournaments
};
