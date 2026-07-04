/**
 * Newsletter pipeline — wraps the existing summarize passes into the
 * unified transformer Pass interface.
 *
 * Architecture: RawItemRow[] → cluster → rank → write → NewsletterEdition
 */
import type { Pipeline } from "../types.js";

import { clusterPass } from "./pass-cluster.js";
import { rankPass } from "./pass-rank.js";
import { createWritePass, writePass } from "./pass-write.js";
import { createNewsletterSink } from "./sink.js";

/** Pipeline definition without sink (for testing / registry) */
export const newsletterPipeline: Pipeline = {
  description: "Weekly newsletter generation from ingested content",
  inputQuery: (params) => ({
    excludeContentTypes: ["card", "deck_list", "set", "vod_transcript"],
    since: typeof params.since === "string" ? params.since : undefined,
  }),
  name: "newsletter",
  passes: [clusterPass, rankPass, writePass],
  schedule: "0 8 * * 5", // Friday 8am
};

/** Create newsletter pipeline with Firestore sink and creator history wired in */
export function createNewsletterPipeline(db: FirebaseFirestore.Firestore): Pipeline {
  return {
    ...newsletterPipeline,
    passes: [clusterPass, rankPass, createWritePass(db)],
    sink: createNewsletterSink(db),
  };
}
