import { Effect } from "effect";

import type { PipelineSink, SinkContext, SinkResult } from "../types.js";
import type { MatchupBaselineDoc } from "./types.js";

import { SinkWriteError } from "../errors.js";

const COLLECTION = "matchup_baselines";

export function createMatchupBaselineSink(db: FirebaseFirestore.Firestore): PipelineSink {
  return {
    write: (outputs: readonly unknown[], _ctx: SinkContext) =>
      Effect.gen(function* () {
        const docs = outputs.filter(isMatchupBaselineDoc);
        let written = 0;
        for (const doc of docs) {
          const docId = `${slugify(doc.archetype)}__${slugify(doc.opponentArchetype)}`;
          yield* Effect.tryPromise({
            catch: (cause) => new SinkWriteError({
              cause,
              collection: COLLECTION,
              message: `Failed to write matchup baseline ${docId}`,
            }),
            try: async () => {
              await db.collection(COLLECTION).doc(docId).set(JSON.parse(JSON.stringify(doc)));
            },
          });
          written += 1;
        }
        return { collection: COLLECTION, documentsWritten: written } satisfies SinkResult;
      }),
  };
}

function isMatchupBaselineDoc(value: unknown): value is MatchupBaselineDoc {
  if (value === null || typeof value !== "object") return false;
  return "archetype" in value && "opponentArchetype" in value && "winPct" in value && "matchCount" in value;
}

function slugify(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/gu, "-").replace(/^-|-$/gu, "");
}
