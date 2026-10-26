import type { Firestore } from "@google-cloud/firestore";

import { isLegalPrinting, RULESET_RULES } from "@pokedojo/logic";
import { CardFunctionsSchema } from "@pokedojo/types";
import { Effect } from "effect";

import { decodeFirestoreDocs } from "../decode.js";
import { BulkReclassifyError, type ReclassifyStore } from "./card-function-reclassify.js";

const CARDS_COLLECTION = "cards";
const CARD_FUNCTIONS_COLLECTION = "card_functions";
const decodeCardFunctionDocs = decodeFirestoreDocs(CardFunctionsSchema);

const wrap = (operation: string) => (cause: unknown) =>
  new BulkReclassifyError({
    cause,
    message: `${operation}: ${cause instanceof Error ? cause.message : String(cause)}`,
  });

export function makeFirestoreReclassifyStore(db: Firestore): ReclassifyStore {
  const listLegalCardIds = (ruleset: Parameters<ReclassifyStore["listLegalCardIds"]>[0]) =>
    Effect.tryPromise({
      catch: wrap("listLegalCardIds"),
      try: async () => {
        const min = RULESET_RULES[ruleset].regMarkMin;
        const col = db.collection(CARDS_COLLECTION);
        const snap = await (min === null ? col.get() : col.where("regulationMark", ">=", min).get());
        const ids: string[] = [];
        for (const d of snap.docs) {
          const data = d.data();
          const name = typeof data.name === "string" ? data.name : "";
          const regulationMark = typeof data.regulationMark === "string" ? data.regulationMark : null;
          if (isLegalPrinting({ name, regulationMark }, ruleset)) ids.push(d.id);
        }
        return ids.sort();
      },
    });

  return {
    listEmptyLegalCardIds: (ruleset) =>
      Effect.gen(function* () {
        const legalIds = new Set(yield* listLegalCardIds(ruleset));
        const snapshot = yield* Effect.tryPromise({
          catch: wrap("listEmptyLegalCardIds"),
          try: () => db.collection(CARD_FUNCTIONS_COLLECTION).get(),
        });
        const docs = yield* decodeCardFunctionDocs({
          collection: CARD_FUNCTIONS_COLLECTION,
          docs: snapshot.docs.map((doc) => ({ data: doc.data(), id: doc.id })),
          operation: "cardFunctionReclassify.listEmptyLegalCardIds",
        }).pipe(
          Effect.mapError(
            (cause) =>
              new BulkReclassifyError({
                cause,
                message: `listEmptyLegalCardIds: ${String(cause)}`,
              }),
          ),
        );
        return docs
          .filter((doc) => legalIds.has(doc.cardId) && doc.entries.length === 0)
          .map((doc) => doc.cardId)
          .sort();
      }),

    listLegalCardIds,

    upsertSeed: (docId, doc) =>
      Effect.tryPromise({
        catch: wrap("upsertSeed"),
        try: () => db.collection(CARD_FUNCTIONS_COLLECTION).doc(docId).set(doc),
      }),
  };
}
