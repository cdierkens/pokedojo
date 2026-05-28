/**
 * Pass 2: Rank — wraps the existing rankClusters function.
 *
 * Takes StoryCluster[] from pass 1 and selects top 5-7 stories.
 */
import { Effect, Schema } from "effect";

import type { RankedStory, StoryCluster } from "../../summarize/types.js";
import type { Pass, PassContext } from "../types.js";

import { GeminiServiceLive } from "../../summarize/gemini.js";
import { rankClusters } from "../../summarize/rank.js";
import { RankedStorySchema } from "../../summarize/types.js";
import { PassExecutionError } from "../errors.js";

export const rankPass: Pass<StoryCluster, RankedStory> = {
  execute: (input: readonly StoryCluster[], _ctx: PassContext) =>
    Effect.gen(function* () {
      const clusters = [...input];

      const ranked = yield* rankClusters(clusters).pipe(
        Effect.mapError(
          (e) => new PassExecutionError({ message: String(e), pass: "rank" }),
        ),
      );

      return ranked;
    }).pipe(
      Effect.provide(GeminiServiceLive),
      Effect.mapError(
        (e) => e instanceof PassExecutionError
          ? e
          : new PassExecutionError({ message: String(e), pass: "rank" }),
      ),
    ),
  name: "rank",
  outputSchema: Schema.Array(RankedStorySchema),
};
