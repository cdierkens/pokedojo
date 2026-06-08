/**
 * Archetype Profiler Sink — writes ArchetypeProfile[] to Firestore.
 *
 * Collection: `archetype_profiles`
 * Document ID: slugified archetype name (e.g., "dragapult-dusknoir")
 */
import { Effect } from "effect";

import type { PipelineSink, SinkContext, SinkResult } from "../types.js";
import type { ArchetypeProfile } from "./types.js";

import { SinkWriteError } from "../errors.js";

const COLLECTION = "archetype_profiles";

export function createArchetypeProfilerSink(db: FirebaseFirestore.Firestore): PipelineSink {
  return {
    write: (outputs: readonly unknown[], _ctx: SinkContext) =>
      Effect.gen(function* () {
        // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- Pipeline guarantees ArchetypeProfile[] output from llm-label pass
        const profiles = outputs as readonly ArchetypeProfile[];
        let written = 0;

        for (const profile of profiles) {
          const docId = slugify(profile.archetype);
          yield* Effect.tryPromise({
            catch: (cause) =>
              new SinkWriteError({
                cause,
                collection: COLLECTION,
                message: `Failed to write profile ${docId}`,
              }),
            try: async () => {
              await db.collection(COLLECTION).doc(docId).set(
                JSON.parse(JSON.stringify(profile)),
              );
            },
          });
          written += 1;
        }

        yield* Effect.logInfo(`Wrote ${written} archetype profiles to Firestore`);

        return { collection: COLLECTION, documentsWritten: written } satisfies SinkResult;
      }),
  };
}

function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}
