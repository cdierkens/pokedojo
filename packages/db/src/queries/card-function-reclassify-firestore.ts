import type { Firestore } from "@google-cloud/firestore";

import { FORMAT_RULES, isLegalPrinting } from "@pokedojo/logic";
import { Effect } from "effect";

import { BulkReclassifyError, type ReclassifyStore } from "./card-function-reclassify.js";

const CARDS_COLLECTION = "cards";
const CARD_FUNCTIONS_COLLECTION = "card_functions";

const wrap = (operation: string) => (cause: unknown) =>
  new BulkReclassifyError({
    cause,
    message: `${operation}: ${cause instanceof Error ? cause.message : String(cause)}`,
  });

export function makeFirestoreReclassifyStore(db: Firestore): ReclassifyStore {
  return {
    listLegalCardIds: (format) =>
      Effect.tryPromise({
        catch: wrap("listLegalCardIds"),
        try: async () => {
          const min = FORMAT_RULES[format].regMarkMin;
          const col = db.collection(CARDS_COLLECTION);
          const snap = await (min === null ? col.get() : col.where("regulationMark", ">=", min).get());
          const ids: string[] = [];
          for (const d of snap.docs) {
            const data = d.data();
            const name = typeof data.name === "string" ? data.name : "";
            const regulationMark = typeof data.regulationMark === "string" ? data.regulationMark : null;
            if (isLegalPrinting({ name, regulationMark }, format)) ids.push(d.id);
          }
          return ids.sort();
        },
      }),

    upsertSeed: (docId, doc) =>
      Effect.tryPromise({
        catch: wrap("upsertSeed"),
        try: () => db.collection(CARD_FUNCTIONS_COLLECTION).doc(docId).set(doc),
      }),
  };
}
