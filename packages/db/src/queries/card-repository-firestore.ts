/**
 * Firestore Card Repository — reads from `cards` and `sets` collections
 * populated by the card-normalizer transformer.
 *
 * Doc IDs:
 * - cards: {tcgdexSetId}-{localId} (e.g., "sv08-076", "30th-c-001")
 * - sets: {tcgdexId} (e.g., "sv08"); Live refs resolve via the liveCode field
 *
 * Failure policy (STRICT): infrastructure errors surface as `RepositoryError`.
 * We never `catchAll` to an empty result — callers must handle real failures
 * at their outermost boundary.
 */
import type {
  CardAbility,
  CardAttack,
  CardNotFoundError,
  CardReference,
  CardRepository,
  CardWeakness,
  ResolvedCard,
  SetInfo,
  SetNotFoundError,
} from "@pokedojo/logic";

import { cardDocId, CardRepository as CardRepositoryTag, padLocalId, RepositoryError } from "@pokedojo/logic";
import { Effect, Layer } from "effect";

import { FirestoreClient, FirestoreClientLive } from "../firestore-client.js";
import { resolveSetDocForLiveCode } from "./live-code.js";

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const CARDS_COLLECTION = "cards";
const SETS_COLLECTION = "sets";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const repoError = (operation: string) => (cause: unknown): RepositoryError =>
  new RepositoryError({
    cause,
    message: `Firestore ${operation} failed: ${cause instanceof Error ? cause.message : String(cause)}`,
    operation,
  });

export function makeCardRepository(db: FirebaseFirestore.Firestore): CardRepository {
  return {
    getAllSets: () =>
      Effect.tryPromise({
        catch: repoError("getAllSets"),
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
      }).pipe(Effect.withSpan("db.cards.getAllSets")),

    getAllStandardCardNames: () =>
      Effect.tryPromise({
        catch: repoError("getAllStandardCardNames"),
        try: async (): Promise<readonly string[]> => {
          // Standard rotation as of April 2026 dropped reg F+G. Keep in sync
          // with getStandardPrintsByName's client-side filter below.
          const snap = await db
            .collection(CARDS_COLLECTION)
            .where("regulationMark", ">=", "H")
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
      }).pipe(Effect.withSpan("db.cards.getAllStandardCardNames")),

    getCard: (ref: CardReference) =>
      Effect.gen(function* () {
        const setDocs = yield* querySetsByLiveCode(db, ref.setCode, "getCard.setLookup");
        const setMatch = resolveSetDocForLiveCode(setDocs);
        if (setMatch._tag === "none") {
          return yield* Effect.fail({
            _tag: "CardNotFoundError" as const,
            message: `Set ${ref.setCode} not found`,
            ref,
          } satisfies CardNotFoundError);
        }
        if (setMatch._tag === "ambiguous") {
          return yield* Effect.fail(ambiguousLiveCode(ref.setCode, setMatch.tcgdexIds));
        }

        const setDoc = setMatch.doc;
        const setDataRaw = setDoc.data();
        const paddingWidth = typeof setDataRaw.paddingWidth === "number" ? setDataRaw.paddingWidth : 3;
        const tcgdexId = typeof setDataRaw.tcgdexId === "string" ? setDataRaw.tcgdexId : setDoc.id;

        const docId = cardDocId(tcgdexId, padLocalId(ref.collectorNumber, paddingWidth));
        const cardSnap = yield* Effect.tryPromise({
          catch: repoError("getCard.cardLookup"),
          try: () => db.collection(CARDS_COLLECTION).doc(docId).get(),
        });

        if (!cardSnap.exists) {
          return yield* Effect.fail({
            _tag: "CardNotFoundError" as const,
            message: `Card ${docId} not found`,
            ref,
          } satisfies CardNotFoundError);
        }

        const data = cardSnap.data() ?? {};
        const setData = setDataRaw ?? {};

        const resolved: ResolvedCard = {
          abilities: projectAbilities(data.abilities),
          attacks: projectAttacks(data.attacks),
          effect: typeof data.effect === "string" ? data.effect : undefined,
          legality: {
            expanded: true,
            standard: typeof data.regulationMark === "string"
              ? data.regulationMark >= "H"
              : false,
          },
          name: typeof data.name === "string" ? data.name : "",
          rarity: typeof data.rarity === "string" ? data.rarity : undefined,
          ref,
          regulationMark: typeof data.regulationMark === "string" ? data.regulationMark : undefined,
          set: {
            liveCode: ref.setCode,
            name: typeof setData.name === "string" ? setData.name : ref.setCode,
            releaseDate: typeof setData.releaseDate === "string" ? setData.releaseDate : "",
            tcgdexId: typeof setData.tcgdexId === "string" ? setData.tcgdexId : "",
          },
          supertype: mapSupertype(typeof data.category === "string" ? data.category : null),
          ...projectScalarFields(data),
          weaknesses: projectWeaknesses(data.weaknesses),
        };

        return resolved;
      }).pipe(Effect.withSpan("db.cards.getCard", { attributes: { "db.cards.collectorNumber": ref.collectorNumber, "db.cards.setCode": ref.setCode } })),

    getCardsByName: (name: string) =>
      Effect.tryPromise({
        catch: repoError("getCardsByName"),
        try: async (): Promise<readonly ResolvedCard[]> => {
          const snap = await db
            .collection(CARDS_COLLECTION)
            .where("name", "==", name)
            .get();

          const cards: ResolvedCard[] = [];
          for (const doc of snap.docs) {
            const data = doc.data();
            const setCode = typeof data.liveCode === "string" ? data.liveCode : "";
            // Keep the raw localId as a string — parseInt would coerce promos
            // like "TG017"/"SV001" to 0. Strip padding so refs stay canonical.
            const localId = canonicalCollectorNumber(typeof data.localId === "string" ? data.localId : "");

            cards.push({
              abilities: projectAbilities(data.abilities),
              attacks: projectAttacks(data.attacks),
              docId: doc.id,
              effect: typeof data.effect === "string" ? data.effect : undefined,
              legality: {
                expanded: true,
                standard: typeof data.regulationMark === "string"
                  ? data.regulationMark >= "H"
                  : false,
              },
              name: typeof data.name === "string" ? data.name : "",
              rarity: typeof data.rarity === "string" ? data.rarity : undefined,
              ref: { collectorNumber: localId, setCode },
              regulationMark: typeof data.regulationMark === "string" ? data.regulationMark : undefined,
              set: {
                liveCode: setCode,
                name: typeof data.setName === "string" ? data.setName : setCode,
                releaseDate: "",
                tcgdexId: typeof data.setId === "string" ? data.setId : "",
              },
              supertype: mapSupertype(typeof data.category === "string" ? data.category : null),
              ...projectScalarFields(data),
              weaknesses: projectWeaknesses(data.weaknesses),
            });
          }
          return cards;
        },
      }).pipe(Effect.withSpan("db.cards.getCardsByName", { attributes: { "db.cards.name": name } })),

    getSetByLiveCode: (liveCode: string) =>
      Effect.gen(function* () {
        const docs = yield* querySetsByLiveCode(db, liveCode, "getSetByLiveCode");
        const resolved = resolveSetDocForLiveCode(docs);

        if (resolved._tag === "none") {
          return yield* Effect.fail({
            _tag: "SetNotFoundError" as const,
            message: `Set ${liveCode} not found`,
            setCode: liveCode,
          } satisfies SetNotFoundError);
        }

        if (resolved._tag === "ambiguous") {
          return yield* Effect.fail(ambiguousLiveCode(liveCode, resolved.tcgdexIds));
        }

        const snap = resolved.doc;
        const data = snap.data() ?? {};
        return {
          liveCode,
          name: typeof data.name === "string" ? data.name : liveCode,
          releaseDate: typeof data.releaseDate === "string" ? data.releaseDate : "",
          tcgdexId: typeof data.tcgdexId === "string" ? data.tcgdexId : "",
        } satisfies SetInfo;
      }).pipe(Effect.withSpan("db.cards.getSetByLiveCode", { attributes: { "db.cards.liveCode": liveCode } })),

    getStandardPrintsByName: (name: string) =>
      Effect.tryPromise({
        catch: repoError("getStandardPrintsByName"),
        try: async (): Promise<readonly ResolvedCard[]> => {
          const snap = await db
            .collection(CARDS_COLLECTION)
            .where("name", "==", name)
            .get();

          const cards: ResolvedCard[] = [];
          for (const doc of snap.docs) {
            const data = doc.data();
            const reg = typeof data.regulationMark === "string" ? data.regulationMark : "";
            if (reg < "H") continue;
            const setCode = typeof data.liveCode === "string" ? data.liveCode : "";
            // Keep the raw localId as a string — parseInt would coerce promos
            // like "TG017"/"SV001" to 0. Strip padding so refs stay canonical.
            const localId = canonicalCollectorNumber(typeof data.localId === "string" ? data.localId : "");

            cards.push({
              abilities: projectAbilities(data.abilities),
              attacks: projectAttacks(data.attacks),
              docId: doc.id,
              effect: typeof data.effect === "string" ? data.effect : undefined,
              legality: { expanded: true, standard: true },
              name: typeof data.name === "string" ? data.name : name,
              rarity: typeof data.rarity === "string" ? data.rarity : undefined,
              ref: { collectorNumber: localId, setCode },
              regulationMark: reg,
              set: {
                liveCode: setCode,
                name: typeof data.setName === "string" ? data.setName : setCode,
                releaseDate: "",
                tcgdexId: typeof data.setId === "string" ? data.setId : "",
              },
              supertype: mapSupertype(typeof data.category === "string" ? data.category : null),
              ...projectScalarFields(data),
              weaknesses: projectWeaknesses(data.weaknesses),
            });
          }
          return cards;
        },
      }).pipe(Effect.withSpan("db.cards.getStandardPrintsByName", { attributes: { "db.cards.name": name } })),
  };
}

function ambiguousLiveCode(liveCode: string, tcgdexIds: readonly string[]): {
  readonly _tag: "AmbiguousLiveCodeError";
  readonly liveCode: string;
  readonly message: string;
  readonly tcgdexIds: readonly string[];
} {
  return {
    _tag: "AmbiguousLiveCodeError" as const,
    liveCode,
    message: `Set data conflict — TCG Live code ${liveCode} maps to ${tcgdexIds.join(", ")}`,
    tcgdexIds,
  };
}

function canonicalCollectorNumber(localId: string): string {
  return /^\d+$/.test(localId) ? localId.replace(/^0+/, "") || "0" : localId;
}

function mapSupertype(category: null | string | undefined): "Energy" | "Pokémon" | "Trainer" {
  if (!category) return "Pokémon";
  const lower = category.toLowerCase();
  if (lower === "energy") return "Energy";
  if (lower === "trainer") return "Trainer";
  return "Pokémon";
}

function projectAbilities(raw: unknown): readonly CardAbility[] {
  if (!Array.isArray(raw)) return [];
  const out: CardAbility[] = [];
  for (const item of raw) {
    if (item === null || typeof item !== "object") continue;
    const record: Record<string, unknown> = { ...item };
    const name = typeof record.name === "string" ? record.name : "";
    if (name.length === 0) continue;
    const effect = typeof record.effect === "string" ? record.effect : "";
    out.push({ effect, name });
  }
  return out;
}

function projectAttacks(raw: unknown): readonly CardAttack[] {
  if (!Array.isArray(raw)) return [];
  const out: CardAttack[] = [];
  for (const item of raw) {
    if (item === null || typeof item !== "object") continue;
    const record: Record<string, unknown> = { ...item };
    const name = typeof record.name === "string" ? record.name : "";
    if (name.length === 0) continue;
    const effect = typeof record.effect === "string" ? record.effect : "";
    out.push({ effect, name });
  }
  return out;
}

function projectScalarFields(data: FirebaseFirestore.DocumentData): {
  readonly dexId?: readonly number[];
  readonly energyType?: string;
  readonly evolveFrom?: string;
  readonly suffix?: string;
  readonly trainerType?: string;
} {
  return {
    dexId: Array.isArray(data.dexId)
      ? data.dexId.filter((n: unknown): n is number => typeof n === "number")
      : undefined,
    energyType: typeof data.energyType === "string" ? data.energyType : undefined,
    evolveFrom: typeof data.evolveFrom === "string" ? data.evolveFrom : undefined,
    suffix: typeof data.suffix === "string" ? data.suffix : undefined,
    trainerType: typeof data.trainerType === "string" ? data.trainerType : undefined,
  };
}

function projectWeaknesses(raw: unknown): readonly CardWeakness[] {
  if (!Array.isArray(raw)) return [];
  const out: CardWeakness[] = [];
  for (const item of raw) {
    if (item === null || typeof item !== "object") continue;
    const record: Record<string, unknown> = { ...item };
    const type = typeof record.type === "string" ? record.type : "";
    if (type.length === 0) continue;
    const value = typeof record.value === "string" ? record.value : undefined;
    out.push(value === undefined ? { type } : { type, value });
  }
  return out;
}

function querySetsByLiveCode(
  db: FirebaseFirestore.Firestore,
  liveCode: string,
  operation: string,
): Effect.Effect<readonly FirebaseFirestore.QueryDocumentSnapshot[], RepositoryError> {
  return Effect.tryPromise({
    catch: repoError(operation),
    try: async () => {
      const snap = await db.collection(SETS_COLLECTION)
        .where("liveCode", "==", liveCode)
        .get();
      return snap.docs;
    },
  });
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
