/**
 * Newsletter Sink — writes completed NewsletterEdition to Firestore.
 *
 * Collection: `newsletter_editions`
 * Document ID: edition.id (date-based, e.g., "2026-05-28")
 */
import { Context, Effect, Layer } from "effect";

import type { NewsletterEdition } from "../../summarize/types.js";
import type { PipelineSink, SinkContext, SinkResult } from "../types.js";
import type { DraftApprovalNotifierService } from "./notify.js";

import { countCreatorAppearances, creatorAppearanceDocId } from "../../editions/creator-history.js";
import { SinkWriteError } from "../errors.js";
import { SinkFirestoreClient } from "../sink-client.js";

// ---------------------------------------------------------------------------
// Sink implementation
// ---------------------------------------------------------------------------

const APPEARANCES_COLLECTION = "creator_appearances";
const COLLECTION = "newsletter_editions";

interface SinkEditionOutcome {
  readonly notify: boolean;
  readonly wrote: boolean;
}

function makeNewsletterSink(
  db: FirebaseFirestore.Firestore,
  notifier?: DraftApprovalNotifierService,
): PipelineSink {
  return {
    write: (outputs: readonly unknown[], _ctx: SinkContext) =>
      Effect.gen(function* () {
        // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- Pipeline guarantees NewsletterEdition[] output from write pass
        const editions = outputs as readonly NewsletterEdition[];
        let written = 0;

        for (const edition of editions) {
          const outcome = yield* Effect.tryPromise({
            catch: (cause) =>
              new SinkWriteError({
                cause,
                collection: COLLECTION,
                message: `Failed to write edition ${edition.id}`,
              }),
            try: () =>
              db.runTransaction(async (tx): Promise<SinkEditionOutcome> => {
                const ref = db.collection(COLLECTION).doc(edition.id);
                const existing = await tx.get(ref);
                if (existing.exists) {
                  const data = existing.data();
                  const status = data?.status;
                  const notifiedAt = data?.approvalNotifiedAt;
                  return {
                    notify:
                      status === "draft" &&
                      (typeof notifiedAt !== "string" || notifiedAt.length === 0),
                    wrote: false,
                  };
                }

                const appearanceRefs = countCreatorAppearances(edition).map((appearance) => ({
                  appearance,
                  ref: db
                    .collection(APPEARANCES_COLLECTION)
                    .doc(creatorAppearanceDocId(edition.id, appearance.creatorId)),
                }));
                const missingAppearances: typeof appearanceRefs = [];
                for (const entry of appearanceRefs) {
                  const existingAppearance = await tx.get(entry.ref);
                  if (!existingAppearance.exists) missingAppearances.push(entry);
                }

                const timestamp = new Date().toISOString();
                tx.set(ref, {
                  createdAt: timestamp,
                  generatedAt: edition.generatedAt,
                  id: edition.id,
                  intro: edition.intro,
                  sections: JSON.parse(JSON.stringify(edition.sections)),
                  status: "draft",
                });
                for (const { appearance, ref: appearanceRef } of missingAppearances) {
                  tx.set(appearanceRef, {
                    creatorId: appearance.creatorId,
                    editionId: edition.id,
                    featuredAt: timestamp,
                    storyCount: appearance.storyCount,
                  });
                }
                return { notify: true, wrote: true };
              }),
          });

          if (outcome.notify && notifier) {
            yield* notifier.notifyDraftReady(edition);

            yield* Effect.tryPromise({
              catch: (cause) =>
                new SinkWriteError({
                  cause,
                  collection: COLLECTION,
                  message: `Failed to record approval notification for ${edition.id}`,
                }),
              try: () =>
                db.collection(COLLECTION).doc(edition.id).update({
                  approvalNotifiedAt: new Date().toISOString(),
                }),
            });
          }

          if (outcome.wrote) {
            written += 1;
          } else {
            yield* Effect.logInfo(`[newsletter] Edition ${edition.id} already exists, skipping write`);
          }
        }

        return { collection: COLLECTION, documentsWritten: written } satisfies SinkResult;
      }),
  };
}

// ---------------------------------------------------------------------------
// Layer
// ---------------------------------------------------------------------------

export const NewsletterSinkLive = Layer.effect(
  Context.GenericTag<PipelineSink>("@pokedojo/NewsletterSink"),
  Effect.map(SinkFirestoreClient, (client) => makeNewsletterSink(client.db)),
);

/** Construct the newsletter sink directly (for pipeline definition) */
export function createNewsletterSink(
  db: FirebaseFirestore.Firestore,
  notifier?: DraftApprovalNotifierService,
): PipelineSink {
  return makeNewsletterSink(db, notifier);
}
