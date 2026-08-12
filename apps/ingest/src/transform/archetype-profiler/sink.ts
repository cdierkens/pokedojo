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
        // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- Pipeline guarantees ArchetypeProfile[] output from group-variant pass
        const profiles = outputs as readonly ArchetypeProfile[];
        const currentDocIds = new Set<string>();
        let written = 0;

        for (const profile of profiles) {
          const docId = slugify(profile.archetype);
          currentDocIds.add(docId);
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

        // Delete stale profiles not in current output
        const staleDeleted = yield* Effect.tryPromise({
          catch: (cause) =>
            new SinkWriteError({
              cause,
              collection: COLLECTION,
              message: "Failed to clean stale profiles",
            }),
          try: async () => {
            const snapshot = await db.collection(COLLECTION).get();
            let deleted = 0;
            for (const doc of snapshot.docs) {
              if (!currentDocIds.has(doc.id)) {
                await doc.ref.delete();
                deleted += 1;
              }
            }
            return deleted;
          },
        });

        if (staleDeleted > 0) {
          yield* Effect.logInfo(`Deleted ${staleDeleted} stale archetype profiles`);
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
