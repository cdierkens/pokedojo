/**
 * Newsletter pipeline — wraps the existing summarize passes into the
 * unified transformer Pass interface.
 *
 * Architecture: RawItemRow[] → cluster → rank → write → NewsletterEdition
 */
import type { Pipeline } from "../types.js";

import { clusterPass } from "./pass-cluster.js";
import { rankPass } from "./pass-rank.js";
import { createNewsletterSink } from "./sink.js";
import { writePass } from "./pass-write.js";

/** Pipeline definition without sink (for testing / registry) */
export const newsletterPipeline: Pipeline = {
  description: "Weekly newsletter generation from ingested content",
  inputQuery: (params) => ({
    excludeContentTypes: ["card", "deck_list", "vod_transcript"],
    since: typeof params.since === "string" ? params.since : undefined,
  }),
  name: "newsletter",
  passes: [clusterPass, rankPass, writePass],
  schedule: "0 8 * * 5", // Friday 8am
};

/** Create newsletter pipeline with Firestore sink wired in */
export function createNewsletterPipeline(db: FirebaseFirestore.Firestore): Pipeline {
  return {
    ...newsletterPipeline,
    sink: createNewsletterSink(db),
  };
}
