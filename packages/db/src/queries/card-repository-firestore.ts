/**
 * Firestore Card Repository — reads from `cards` and `sets` collections
 * populated by the card-normalizer transformer.
 *
 * Doc IDs:
 * - cards: {LIVE_CODE}-{localId} (e.g., "SSP-076")
 * - sets: {liveCode} (e.g., "SSP")
 */
import type {
  CardNotFoundError,
  CardReference,
  CardRepository,
  ResolvedCard,
  SetInfo,
  SetNotFoundError,
} from "@pokedojo/logic";

import { CardRepository as CardRepositoryTag } from "@pokedojo/logic";
import { Effect, Layer } from "effect";

import { FirestoreClient, FirestoreClientLive } from "../firestore-client.js";

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const CARDS_COLLECTION = "cards";
const SETS_COLLECTION = "sets";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

export function makeCardRepository(db: FirebaseFirestore.Firestore): CardRepository {
  return {
    getAllSets: () =>
      Effect.tryPromise({
        catch: (err) => ({ _tag: "FirestoreError", cause: err }),
        try: async (): Promise<readonly SetInfo[]> => {
          const snap = await db.collection(SETS_COLLECTION).get();
          const sets: SetInfo[] = [];
          for (const doc of snap.docs) {
            const data = doc.data();
            sets.push({
              liveCode: typeof data.liveCode === "string" ? data.liveCode : doc.id,
              name: typeof data.name === "string" ? data.name : doc.id,
              releaseDate: typeof data.releaseDate === "string" ? data.releaseDate : "",
              tcgdexId: typeof data.tcgdexId === "string" ? data.tcgdexId : "",
            });
          }
          return sets;
        },
      }).pipe(
        Effect.catchAll(() => {
          const empty: readonly SetInfo[] = [];
          return Effect.succeed(empty);
        }),
        Effect.withSpan("db.cards.getAllSets"),
      ),

    getAllStandardCardNames: () =>
      Effect.tryPromise({
        catch: (err) => ({ _tag: "FirestoreError", cause: err }),
        try: async (): Promise<readonly string[]> => {
          const snap = await db
            .collection(CARDS_COLLECTION)
            .where("regulationMark", ">=", "G")
            .get();

          const names = new Set<string>();
          for (const doc of snap.docs) {
            const data = doc.data();
            if (typeof data.name === "string" && data.name.length > 0) {
              names.add(data.name);
            }
          }
          return Array.from(names).sort();
        },
      }).pipe(
        Effect.catchAll(() => {
          const empty: readonly string[] = [];
          return Effect.succeed(empty);
        }),
        Effect.withSpan("db.cards.getAllStandardCardNames"),
      ),

    getCard: (ref: CardReference) =>
      Effect.gen(function* () {
        // First get the set to know padding width
        const setDoc = yield* Effect.tryPromise({
          catch: (): CardNotFoundError => ({
            _tag: "CardNotFoundError",
            message: `Set ${ref.setCode} not found`,
            ref,
          }),
          try: () => db.collection(SETS_COLLECTION).doc(ref.setCode).get(),
        });

        const paddingWidth = setDoc.exists
          ? (typeof setDoc.data()?.paddingWidth === "number" ? setDoc.data()?.paddingWidth ?? 3 : 3)
          : 3;

        const docId = cardDocId(ref.setCode, ref.collectorNumber, paddingWidth);
        const cardSnap = yield* Effect.tryPromise({
          catch: (): CardNotFoundError => ({
            _tag: "CardNotFoundError",
            message: `Card ${docId} not found in Firestore`,
            ref,
          }),
          try: () => db.collection(CARDS_COLLECTION).doc(docId).get(),
        });

        if (!cardSnap.exists) {
          return yield* Effect.fail({
            _tag: "CardNotFoundError" as const,
            message: `Card ${docId} not found`,
            ref,
          });
        }

        const data = cardSnap.data() ?? {};
        const setData = setDoc.exists ? setDoc.data() ?? {} : {};

        const resolved: ResolvedCard = {
          legality: {
            expanded: true, // Default — actual legality from regulationMark
            standard: typeof data.regulationMark === "string"
              ? data.regulationMark >= "G"
              : false,
          },
          name: typeof data.name === "string" ? data.name : "",
          ref,
          regulationMark: typeof data.regulationMark === "string" ? data.regulationMark : undefined,
          set: {
            liveCode: ref.setCode,
            name: typeof setData.name === "string" ? setData.name : ref.setCode,
            releaseDate: typeof setData.releaseDate === "string" ? setData.releaseDate : "",
            tcgdexId: typeof setData.tcgdexId === "string" ? setData.tcgdexId : "",
          },
          supertype: mapSupertype(typeof data.category === "string" ? data.category : null),
        };

        return resolved;
      }).pipe(Effect.withSpan("db.cards.getCard", { attributes: { "db.cards.collectorNumber": ref.collectorNumber, "db.cards.setCode": ref.setCode } })),

    getCardsByName: (name: string) =>
      Effect.tryPromise({
        catch: (err) => ({ _tag: "FirestoreError", cause: err }),
        try: async (): Promise<readonly ResolvedCard[]> => {
          const snap = await db
            .collection(CARDS_COLLECTION)
            .where("name", "==", name)
            .get();

          const cards: ResolvedCard[] = [];
          for (const doc of snap.docs) {
            const data = doc.data();
            const parts = doc.id.split("-");
            const setCode = parts[0] ?? "";
            const localId = parts.slice(1).join("-");
            const collectorNumber = parseInt(localId, 10) || 0;

            cards.push({
              legality: {
                expanded: true,
                standard: typeof data.regulationMark === "string"
                  ? data.regulationMark >= "G"
                  : false,
              },
              name: typeof data.name === "string" ? data.name : "",
              ref: { collectorNumber, setCode },
              regulationMark: typeof data.regulationMark === "string" ? data.regulationMark : undefined,
              set: {
                liveCode: setCode,
                name: typeof data.setName === "string" ? data.setName : setCode,
                releaseDate: "",
                tcgdexId: typeof data.setId === "string" ? data.setId : "",
              },
              supertype: mapSupertype(typeof data.category === "string" ? data.category : null),
            });
          }
          return cards;
        },
      }).pipe(
        Effect.catchAll(() => {
          const empty: readonly ResolvedCard[] = [];
          return Effect.succeed(empty);
        }),
        Effect.withSpan("db.cards.getCardsByName", { attributes: { "db.cards.name": name } }),
      ),

    getSetByLiveCode: (liveCode: string) =>
      Effect.gen(function* () {
        const snap = yield* Effect.tryPromise({
          catch: (): SetNotFoundError => ({
            _tag: "SetNotFoundError",
            message: `Set ${liveCode} not found`,
            setCode: liveCode,
          }),
          try: () => db.collection(SETS_COLLECTION).doc(liveCode).get(),
        });

        if (!snap.exists) {
          return yield* Effect.fail({
            _tag: "SetNotFoundError" as const,
            message: `Set ${liveCode} not found`,
            setCode: liveCode,
          });
        }

        const data = snap.data() ?? {};
        return {
          liveCode,
          name: typeof data.name === "string" ? data.name : liveCode,
          releaseDate: typeof data.releaseDate === "string" ? data.releaseDate : "",
          tcgdexId: typeof data.tcgdexId === "string" ? data.tcgdexId : "",
        } satisfies SetInfo;
      }).pipe(Effect.withSpan("db.cards.getSetByLiveCode", { attributes: { "db.cards.liveCode": liveCode } })),
  };
}

function cardDocId(setCode: string, collectorNumber: number, paddingWidth: number): string {
  return `${setCode}-${padCollectorNumber(collectorNumber, paddingWidth)}`;
}

function mapSupertype(category: null | string | undefined): "Energy" | "Pokémon" | "Trainer" {
  if (!category) return "Pokémon";
  const lower = category.toLowerCase();
  if (lower === "energy") return "Energy";
  if (lower === "trainer") return "Trainer";
  return "Pokémon";
}

// ---------------------------------------------------------------------------
// Implementation
// ---------------------------------------------------------------------------

function padCollectorNumber(num: number, paddingWidth: number): string {
  return String(num).padStart(paddingWidth, "0");
}

// ---------------------------------------------------------------------------
// Layer
// ---------------------------------------------------------------------------

export const CardRepositoryLayer = Layer.effect(
  CardRepositoryTag,
  Effect.gen(function* () {
    const { db } = yield* FirestoreClient;
    return makeCardRepository(db);
  }),
);

export const CardRepositoryLive = CardRepositoryLayer.pipe(
  Layer.provide(FirestoreClientLive),
);
