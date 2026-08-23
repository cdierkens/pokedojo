import type { Firestore } from "@google-cloud/firestore";

import { Effect } from "effect";

import { BulkReclassifyError, type ReclassifyStore } from "./card-function-reclassify.js";

const CARDS_COLLECTION = "cards";
const CARD_FUNCTIONS_COLLECTION = "card_functions";
const CURSOR_DOC = "card-functions";
const RECLASSIFY_STATE_COLLECTION = "reclassify_state";

const wrap = (operation: string) => (cause: unknown) =>
  new BulkReclassifyError({
    cause,
    message: `${operation}: ${cause instanceof Error ? cause.message : String(cause)}`,
  });

export function makeFirestoreReclassifyStore(db: Firestore): ReclassifyStore {
  return {
    listStandardCardIds: () =>
      Effect.tryPromise({
        catch: wrap("listStandardCardIds"),
        try: async () => {
          const snap = await db.collection(CARDS_COLLECTION).where("regulationMark", ">=", "H").get();
          return snap.docs.map((d) => d.id).sort();
        },
      }),

    readCursor: () =>
      Effect.tryPromise({
        catch: wrap("readCursor"),
        try: async () => {
          const snap = await db.collection(RECLASSIFY_STATE_COLLECTION).doc(CURSOR_DOC).get();
          if (!snap.exists) return null;
          const value = snap.data()?.lastDocId;
          return typeof value === "string" ? value : null;
        },
      }),

    upsertSeed: (docId, doc) =>
      Effect.tryPromise({
        catch: wrap("upsertSeed"),
        try: () => db.collection(CARD_FUNCTIONS_COLLECTION).doc(docId).set(doc),
      }),

    writeCursor: (docId) =>
      Effect.tryPromise({
        catch: wrap("writeCursor"),
        try: () =>
          db.collection(RECLASSIFY_STATE_COLLECTION).doc(CURSOR_DOC).set({
            lastDocId: docId,
            updatedAt: new Date().toISOString(),
          }),
      }),
  };
}
