/**
 * Pass 3: Write — wraps the existing writeEdition function.
 *
 * Takes RankedStory[] from pass 2 and generates the full newsletter edition.
 * Pulls clusters from passOutputs["cluster"] and items from rawItems.
 */
import { Effect, Schema } from "effect";

import type { NewsletterEdition, RankedStory, StoryCluster } from "../../summarize/types.js";
import type { Pass, PassContext } from "../types.js";

import { toNewsletterItem } from "../../bigquery/schema.js";
import { GeminiServiceLive } from "../../summarize/gemini.js";
import { NewsletterEditionSchema } from "../../summarize/types.js";
import { writeEdition } from "../../summarize/write.js";
import { PassExecutionError } from "../errors.js";

export const writePass: Pass<RankedStory, NewsletterEdition> = {
  execute: (input: readonly RankedStory[], ctx: PassContext) =>
    Effect.gen(function* () {
      const ranked = [...input];

      // Pull clusters from previous pass output
      // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- Pass outputs are untyped; cluster pass guarantees StoryCluster[]
      const clusters = (ctx.passOutputs.cluster ?? []) as readonly StoryCluster[];
      if (clusters.length === 0) {
        return yield* Effect.fail(
          new PassExecutionError({
            message: "No clusters available from previous pass",
            pass: "write",
          }),
        );
      }

      // Convert raw items for the write pass (needs source URLs)
      const items = (ctx.rawItems ?? []).map(toNewsletterItem);

      const edition = yield* writeEdition(ranked, [...clusters], items).pipe(
        Effect.mapError(
          (e) => new PassExecutionError({ message: String(e), pass: "write" }),
        ),
      );

      return [edition];
    }).pipe(
      Effect.provide(GeminiServiceLive),
      Effect.mapError(
        (e) => e instanceof PassExecutionError
          ? e
          : new PassExecutionError({ message: String(e), pass: "write" }),
      ),
    ),
  name: "write",
  outputSchema: Schema.Array(NewsletterEditionSchema),
};
