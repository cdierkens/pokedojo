import { FormatWindowDocSchema } from "@pokedojo/types";
import { Effect, Schema } from "effect";

import type { PipelineSink, SinkContext, SinkResult } from "../types.js";

import { SinkWriteError } from "../errors.js";

const COLLECTION = "format_windows";
const isFormatWindowDoc = Schema.is(FormatWindowDocSchema);

/**
 * Writes at most one `format_windows/standard` document. An empty pass result
 * writes nothing, so a skipped or invalid upstream run leaves the last good
 * document in place.
 */
export function createFormatWindowSink(db: FirebaseFirestore.Firestore): PipelineSink {
  return {
    write: (outputs: readonly unknown[], _ctx: SinkContext) =>
      Effect.gen(function* () {
        const doc = outputs.find(isFormatWindowDoc);
        if (doc === undefined) {
          return { collection: COLLECTION, documentsWritten: 0 } satisfies SinkResult;
        }

        yield* Effect.tryPromise({
          catch: (cause) => new SinkWriteError({
            cause,
            collection: COLLECTION,
            message: "Failed to write the current Standard format window",
          }),
          try: () => db.collection(COLLECTION).doc("standard").set(doc),
        });

        return { collection: COLLECTION, documentsWritten: 1 } satisfies SinkResult;
      }),
  };
}
