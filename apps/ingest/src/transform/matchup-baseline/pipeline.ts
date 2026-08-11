import type { Pipeline, PipelineSink } from "../types.js";

import { normalizeMatchupBaselinesPass } from "./pass-normalize.js";
import { createMatchupBaselineSink } from "./sink.js";

export function makeMatchupBaselinePipeline(sink?: PipelineSink): Pipeline {
  return {
    description: "Project Limitless matchup win-rate baselines into Firestore",
    inputQuery: (params) => ({
      contentType: "matchup_baseline",
      limit: typeof params.limit === "number" ? params.limit : 1000,
      since: typeof params.since === "string" ? params.since : undefined,
      source: "limitless",
    }),
    name: "matchup-baseline",
    passes: [normalizeMatchupBaselinesPass],
    schedule: "0 7 * * 0",
    sink,
  };
}

export const matchupBaselinePipeline: Pipeline = makeMatchupBaselinePipeline();

export function createMatchupBaselinePipelineWithSink(db: FirebaseFirestore.Firestore): Pipeline {
  return makeMatchupBaselinePipeline(createMatchupBaselineSink(db));
}
