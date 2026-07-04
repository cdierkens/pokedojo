/**
 * Pass 3: Write — wraps the existing writeEdition function.
 *
 * Takes RankedStory[] from pass 2 and generates the full newsletter edition.
 * Pulls clusters from passOutputs["cluster"] and items from rawItems.
 * Queries creator history from Firestore to avoid over-featuring creators.
 */
import { Effect, Layer, Schema } from "effect";

import type { CreatorAppearance } from "../../editions/creator-history.js";
import type { NewsletterEdition, RankedStory, StoryCluster } from "../../summarize/types.js";
import type { Pass, PassContext } from "../types.js";

import { toNewsletterItem } from "../../bigquery/schema.js";
import { CreatorHistory, CreatorHistoryLive } from "../../editions/creator-history.js";
import { FirestoreClient } from "../../editions/store.js";
import { GeminiServiceLive } from "../../summarize/gemini.js";
import { NewsletterEditionSchema } from "../../summarize/types.js";
import { writeEdition } from "../../summarize/write.js";
import { PassExecutionError } from "../errors.js";

const HISTORY_LOOKBACK_WEEKS = 4;

/** Default write pass without creator history (for testing / standalone use) */
export const writePass: Pass<RankedStory, NewsletterEdition> = createWritePass();

/** Create a write pass with optional Firestore-backed creator history */
export function createWritePass(db?: FirebaseFirestore.Firestore): Pass<RankedStory, NewsletterEdition> {
  return {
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

        // Query creator history for inter-edition diversity (graceful degradation)
        let creatorHistory: readonly CreatorAppearance[] = [];
        if (db) {
          const historyResult = yield* Effect.either(
            loadCreatorHistory(db),
          );
          if (historyResult._tag === "Right") {
            creatorHistory = historyResult.right;
            yield* Effect.logInfo(
              `Loaded ${String(creatorHistory.length)} creator history entries (${String(HISTORY_LOOKBACK_WEEKS)}w lookback)`,
            );
          } else {
            yield* Effect.logWarning(
              `Creator history unavailable, continuing without: ${String(historyResult.left)}`,
            );
          }
        }

        const edition = yield* writeEdition(ranked, [...clusters], items, { creatorHistory }).pipe(
          Effect.mapError(
            (e) => new PassExecutionError({ message: String(e), pass: "write" }),
          ),
        );

        // Record this edition's creator appearances for future lookups
        if (db && edition) {
          yield* Effect.either(recordCreatorAppearances(db, edition));
        }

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
}

// ---------------------------------------------------------------------------
// Creator history helpers
// ---------------------------------------------------------------------------

function countAppearances(
  edition: NewsletterEdition,
): readonly { readonly creatorId: string; readonly storyCount: number }[] {
  const counts = new Map<string, number>();
  for (const section of edition.sections) {
    for (const story of section.stories) {
      for (const source of story.sources) {
        counts.set(source.label, (counts.get(source.label) ?? 0) + 1);
      }
    }
  }
  return Array.from(counts.entries())
    .map(([creatorId, storyCount]) => ({ creatorId, storyCount }))
    .sort((a, b) => b.storyCount - a.storyCount || a.creatorId.localeCompare(b.creatorId));
}

function loadCreatorHistory(
  db: FirebaseFirestore.Firestore,
): Effect.Effect<readonly CreatorAppearance[], PassExecutionError> {
  return Effect.gen(function* () {
    const service = yield* CreatorHistory;
    return yield* service.getRecentAppearances(HISTORY_LOOKBACK_WEEKS);
  }).pipe(
    Effect.provide(CreatorHistoryLive.pipe(
      Layer.provide(Layer.succeed(FirestoreClient, { instance: db })),
    )),
    Effect.mapError(
      (e) => new PassExecutionError({ message: String(e), pass: "write" }),
    ),
  );
}

function recordCreatorAppearances(
  db: FirebaseFirestore.Firestore,
  edition: NewsletterEdition,
): Effect.Effect<void, PassExecutionError> {
  const counts = countAppearances(edition);
  if (counts.length === 0) return Effect.void;
  return Effect.gen(function* () {
    const service = yield* CreatorHistory;
    yield* service.recordAppearances(edition.id, counts);
  }).pipe(
    Effect.provide(CreatorHistoryLive.pipe(
      Layer.provide(Layer.succeed(FirestoreClient, { instance: db })),
    )),
    Effect.mapError(
      (e) => new PassExecutionError({ message: String(e), pass: "write" }),
    ),
  );
}
