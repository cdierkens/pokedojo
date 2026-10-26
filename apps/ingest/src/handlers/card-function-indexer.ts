/**
 * POST /transform/card-function-indexer — incremental classify + embed for a
 * ruleset's legal card pool. Not a `Pipeline`: it reads Firestore, not BigQuery.
 */
import { HttpServerRequest, HttpServerResponse } from "@effect/platform";
import {
  CardFunctionClassifier,
  CardFunctionClassifierLive,
  CardFunctionQueries,
  CardFunctionQueriesLive,
  CardSearchLive,
  decodeFirestoreDocs,
  EmbeddingCardDocSchema,
  EmbeddingStore,
  EmbeddingStoreLive,
  FirestoreClient,
  FirestoreClientLive,
  VertexAiLive,
  VertexAiService,
} from "@pokedojo/db";
import { isLegalPrinting, RULESET_RULES, RULESETS } from "@pokedojo/logic";
import { LOW_CONFIDENCE_THRESHOLD } from "@pokedojo/types";
import { Data, Effect, Layer, Schema } from "effect";

import { type IndexerDeps, runCardFunctionIndexer } from "../indexer/card-function-indexer.js";

const CARDS_COLLECTION = "cards";
const REPORTS_COLLECTION = "indexer_reports";

const Body = Schema.Struct({
  /** Compatibility alias for older scripts. `ruleset` wins when both are sent. */
  format: Schema.optional(Schema.Literal(...RULESETS)),
  ruleset: Schema.optional(Schema.Literal(...RULESETS)),
});

class IndexerIoError extends Data.TaggedError("IndexerIoError")<{
  readonly cause: unknown;
  readonly operation: string;
}> {}

const decodeCards = decodeFirestoreDocs(EmbeddingCardDocSchema);

const BaseLayer = Layer.mergeAll(FirestoreClientLive, VertexAiLive, EmbeddingStoreLive);

const IndexerLayer = Layer.mergeAll(CardFunctionClassifierLive, CardFunctionQueriesLive).pipe(
  Layer.provideMerge(Layer.provideMerge(CardSearchLive, BaseLayer)),
);

export const cardFunctionIndexerHandler = Effect.gen(function* () {
  const body = yield* HttpServerRequest.schemaBodyJson(Body);
  const ruleset = body.ruleset ?? body.format ?? "standard";

  const { db } = yield* FirestoreClient;
  const classifier = yield* CardFunctionClassifier;
  const queries = yield* CardFunctionQueries;
  const embeddings = yield* EmbeddingStore;
  const vertex = yield* VertexAiService;

  const deps: IndexerDeps = {
    appendEmbeddings: (rows) => embeddings.append(ruleset, rows),
    classify: (id) => classifier.classify(id),
    embedTexts: (texts) => vertex.embedBatch([...texts]),
    listClassifiedIds: () => queries.listClassifiedIds(),
    listEmbeddedIds: (r) => embeddings.ids(r),
    listLegalCards: (r) =>
      Effect.gen(function* () {
        const min = RULESET_RULES[r].regMarkMin;
        const col = db.collection(CARDS_COLLECTION);
        const snap = yield* Effect.tryPromise({
          catch: (cause) => new IndexerIoError({ cause, operation: "listLegalCards" }),
          try: () => (min === null ? col.get() : col.where("regulationMark", ">=", min).get()),
        });
        const legal = snap.docs.filter((d) => {
          const data = d.data();
          const name = typeof data.name === "string" ? data.name : "";
          const regulationMark = typeof data.regulationMark === "string" ? data.regulationMark : null;
          return isLegalPrinting({ name, regulationMark }, r);
        });
        return yield* decodeCards({
          collection: CARDS_COLLECTION,
          docs: legal.map((d) => ({ data: { ...d.data(), docId: d.id }, id: d.id })),
          operation: "cardFunctionIndexer.listLegalCards",
        });
      }),
    lowConfidenceCount: (legalIds) =>
      Effect.map(
        queries.listLowConfidence(LOW_CONFIDENCE_THRESHOLD),
        (docs) => docs.filter((doc) => legalIds.has(doc.cardId)).length,
      ),
    writeReport: (report) =>
      Effect.tryPromise({
        catch: (cause) => new IndexerIoError({ cause, operation: "writeReport" }),
        try: () => db.collection(REPORTS_COLLECTION).doc(report.ruleset).set(report),
      }),
    zeroEntryCount: (legalIds) =>
      Effect.map(
        queries.listAll(),
        (docs) => [...docs].filter(([cardId, entries]) => legalIds.has(cardId) && entries.length === 0).length,
      ),
  };

  const report = yield* runCardFunctionIndexer(ruleset, deps);
  yield* Effect.logInfo("card-function-indexer complete").pipe(
    Effect.annotateLogs({ report: JSON.stringify(report) }),
  );
  return yield* HttpServerResponse.json(report);
}).pipe(
  Effect.provide(IndexerLayer),
  Effect.catchAll((error) => {
    const tag = error && typeof error === "object" && "_tag" in error ? String(error._tag) : "Unknown";
    if (tag === "ParseError" || tag === "RequestError") {
      return HttpServerResponse.json({ error: "Invalid request body" }, { status: 400 });
    }
    if (tag === "RulesetNotPopulatedError") {
      return HttpServerResponse.json({ error: "Ruleset not populated" }, { status: 422 });
    }
    return Effect.logError("card-function-indexer failed", error).pipe(
      Effect.andThen(HttpServerResponse.json({ error: String(error) }, { status: 500 })),
    );
  }),
);
