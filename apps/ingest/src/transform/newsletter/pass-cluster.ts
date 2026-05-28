/**
 * Pass 1: Cluster — wraps the existing clusterItems function.
 *
 * Converts RawItemRow[] → NewsletterItem[], then clusters by topic.
 */
import { Effect, Schema } from "effect";

import type { RawItemRow } from "../../bigquery/schema.js";
import type { StoryCluster } from "../../summarize/types.js";
import type { Pass, PassContext } from "../types.js";

import { toNewsletterItem } from "../../bigquery/schema.js";
import { clusterItems } from "../../summarize/cluster.js";
import { GeminiServiceLive } from "../../summarize/gemini.js";
import { StoryClusterSchema } from "../../summarize/types.js";
import { PassExecutionError } from "../errors.js";

export const clusterPass: Pass<RawItemRow, StoryCluster> = {
  execute: (input: readonly RawItemRow[], _ctx: PassContext) =>
    Effect.gen(function* () {
      const items = input.map(toNewsletterItem);

      if (items.length < 3) {
        return yield* Effect.fail(
          new PassExecutionError({
            message: `Not enough items to cluster (got ${items.length}, need at least 3)`,
            pass: "cluster",
          }),
        );
      }

      const clusters = yield* clusterItems(items).pipe(
        Effect.mapError(
          (e) => new PassExecutionError({ message: String(e), pass: "cluster" }),
        ),
      );

      return clusters;
    }).pipe(
      Effect.provide(GeminiServiceLive),
      Effect.mapError(
        (e) => e instanceof PassExecutionError
          ? e
          : new PassExecutionError({ message: String(e), pass: "cluster" }),
      ),
    ),
  name: "cluster",
  outputSchema: Schema.Array(StoryClusterSchema),
};
