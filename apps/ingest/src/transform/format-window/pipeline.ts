import type { Pipeline, PipelineSink } from "../types.js";

import { formatWindowPass } from "./pass.js";
import { createFormatWindowSink } from "./sink.js";

export function makeFormatWindowPipeline(sink?: PipelineSink): Pipeline {
  return {
    description: "Project the latest Limitless meta snapshot into the current Standard format window",
    inputQuery: (params) => ({
      contentType: "meta_snapshot",
      limit: typeof params.limit === "number" ? params.limit : 1000,
      source: "limitless",
    }),
    name: "format-window",
    passes: [formatWindowPass],
    schedule: "0 13 * * 3", // Wednesday 13:00 UTC, after the 12:00 Limitless meta run
    sink,
    useWatermark: false,
  };
}

export const formatWindowPipeline: Pipeline = makeFormatWindowPipeline();

export function createFormatWindowPipelineWithSink(db: FirebaseFirestore.Firestore): Pipeline {
  return makeFormatWindowPipeline(createFormatWindowSink(db));
}
