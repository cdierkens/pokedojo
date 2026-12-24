/**
 * Newsletter pipeline — wraps the existing summarize passes into the
 * unified transformer Pass interface.
 *
 * Architecture: RawItemRow[] → cluster → rank → write → NewsletterEdition
 */
import type { Pipeline, PipelineInputQuery, PipelineParams } from "../types.js";
import type { DraftApprovalNotifierService } from "./notify.js";

import { clusterPass } from "./pass-cluster.js";
import { rankPass } from "./pass-rank.js";
import { createWritePass, writePass } from "./pass-write.js";
import { createNewsletterSink } from "./sink.js";

/** Content types eligible for the newsletter (shared with the manual curate job). */
export const NEWSLETTER_CONTENT_TYPES = [
  "article",
  "community_video",
  "post",
  "tournament_result",
  "tweet",
  "vod_transcript",
] as const;

const LOOKBACK_DAYS = 7;
const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000;
const MAX_ITEMS = 1000;

/**
 * Thursday 14:00 UTC, after the last daily source scrape (RSS at 13:00 UTC).
 * Matches the `pokedojo-newsletter-weekly` Cloud Scheduler job in `infra/ingest.ts`.
 */
export const NEWSLETTER_SCHEDULE = "0 14 * * 4";

/**
 * The newsletter is "the last week of news", so the window is on published_at,
 * not the ingest watermark — otherwise a newly added or backfilled source floods
 * the pool with whatever it ingested most recently.
 */
export function newsletterInputQuery(
  params: PipelineParams,
  now: Date = new Date(),
): PipelineInputQuery {
  const publishedSince = typeof params.since === "string"
    ? params.since
    : new Date(now.getTime() - LOOKBACK_DAYS * MILLISECONDS_PER_DAY).toISOString();

  return {
    includeContentTypes: NEWSLETTER_CONTENT_TYPES,
    limit: MAX_ITEMS,
    publishedSince,
  };
}

/** Pipeline definition without sink (for testing / registry) */
export const newsletterPipeline: Pipeline = {
  description: "Weekly newsletter generation from content published in the last 7 days",
  inputQuery: (params) => newsletterInputQuery(params),
  name: "newsletter",
  passes: [clusterPass, rankPass, writePass],
  schedule: NEWSLETTER_SCHEDULE,
  useWatermark: false,
};

/** Create newsletter pipeline with Firestore sink and creator history wired in */
export function createNewsletterPipeline(
  db: FirebaseFirestore.Firestore,
  notifier?: DraftApprovalNotifierService,
): Pipeline {
  return {
    ...newsletterPipeline,
    passes: [clusterPass, rankPass, createWritePass(db)],
    sink: createNewsletterSink(db, notifier),
  };
}
