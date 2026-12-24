/**
 * CardSearch Firestore Implementation
 *
 * Uses `searchTokens` array-contains queries for single-token lookups.
 * Multi-token queries use the first token for the indexed query and
 * intersect remaining tokens client-side.
 */
import {
  cardDocId,
  cardImageUrl,
  DEFAULT_PADDING_WIDTH,
  isSelfHostedSetId,
  normalizeRegMark,
  padLocalId,
  regMarkFloor,
} from "@pokedojo/logic";
import { Effect, Layer } from "effect";

import type { CardSearchOptions, CardSearchQueryError, CardSearchResult } from "./card-search.js";

import { FirestoreClient, FirestoreClientLive } from "../firestore-client.js";
import { CardSearch } from "./card-search.js";
import { classifyFirestoreError } from "./errors.js";
import { resolveSetDocForLiveCode } from "./live-code.js";

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const CARDS_COLLECTION = "cards";
const SETS_COLLECTION = "sets";
const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;

interface PlayableSetDoc {
  readonly liveCode: string;
  readonly paddingWidth: number;
  readonly tcgdexId: string;
}

export function makeCardSearch(db: FirebaseFirestore.Firestore): CardSearch {
  const executeTokenQuery = (
    token: string,
    opts?: CardSearchOptions,
  ): Effect.Effect<CardSearchResult[], CardSearchQueryError> =>
    Effect.tryPromise({
      catch: (err) => classifyFirestoreError("cardSearch.searchByToken", err),
      try: async () => {
        const limit = Math.min(opts?.limit ?? DEFAULT_LIMIT, MAX_LIMIT);
        const minReg = opts?.regMarkMin;

        let query: FirebaseFirestore.Query = db
          .collection(CARDS_COLLECTION)
          .where("searchTokens", "array-contains", token.toLowerCase());

        if (minReg) {
          query = query.where("regulationMark", ">=", minReg);
        }

        query = query.limit(limit);

        const snap = await query.get();
        const results: CardSearchResult[] = [];

        for (const doc of snap.docs) {
          results.push(docToResult(doc.id, doc.data()));
        }

        return results;
      },
    });

  return {
    getByDocId: (docId) =>
      Effect.tryPromise({
        catch: (err) => classifyFirestoreError("cardSearch.getByDocId", err),
        try: async () => {
          const snap = await db.collection(CARDS_COLLECTION).doc(docId).get();
          if (!snap.exists) return null;
          return docToResult(snap.id, snap.data() ?? {});
        },
      }).pipe(
        Effect.withSpan("db.cardSearch.getByDocId", { attributes: { "db.cardSearch.docId": docId } }),
      ),

    getByRef: (ref) =>
      Effect.gen(function* () {
        const setSnap = yield* Effect.tryPromise({
          catch: (err) => classifyFirestoreError("cardSearch.getByRef.setLookup", err),
          try: () => db.collection(SETS_COLLECTION)
            .where("liveCode", "==", ref.setCode)
            .get(),
        });
        const resolved = resolveSetDocForLiveCode(setSnap.docs);
        if (resolved._tag === "none") return null;
        if (resolved._tag === "ambiguous") return yield* Effect.fail(ambiguousLiveCode(ref.setCode, resolved.tcgdexIds));
        const set = playableSetFromDoc(resolved.doc);

        const docId = cardDocId(set.tcgdexId, padLocalId(ref.collectorNumber, set.paddingWidth));
        const cardSnap = yield* Effect.tryPromise({
          catch: (err) => classifyFirestoreError("cardSearch.getByRef.cardLookup", err),
          try: () => db.collection(CARDS_COLLECTION).doc(docId).get(),
        });

        if (!cardSnap.exists) return null;
        return docToResult(cardSnap.id, cardSnap.data() ?? {});
      }).pipe(
        Effect.withSpan("db.cardSearch.getByRef", {
          attributes: {
            "db.cardSearch.collectorNumber": ref.collectorNumber,
            "db.cardSearch.setCode": ref.setCode,
          },
        }),
      ),

    getByRefs: (refs) =>
      Effect.gen(function* () {
        const uniqueSetCodes = Array.from(new Set(refs.map((r) => r.setCode)));
        const setSnaps = yield* Effect.all(
          uniqueSetCodes.map((setCode) =>
            Effect.tryPromise({
              catch: (err) => classifyFirestoreError("cardSearch.getByRefs.setLookup", err),
              try: () => db.collection(SETS_COLLECTION)
                .where("liveCode", "==", setCode)
                .get(),
            }).pipe(Effect.map((snap) => ({ setCode, snap }))),
          ),
          { concurrency: "unbounded" },
        );

        const setsByLiveCode = new Map<string, PlayableSetDoc>();
        for (const { setCode, snap } of setSnaps) {
          const resolved = resolveSetDocForLiveCode(snap.docs);
          if (resolved._tag === "none") continue;
          if (resolved._tag === "ambiguous") return yield* Effect.fail(ambiguousLiveCode(setCode, resolved.tcgdexIds));
          setsByLiveCode.set(setCode, playableSetFromDoc(resolved.doc));
        }

        const cardSnaps = yield* Effect.all(
          refs.map((ref) => {
            const set = setsByLiveCode.get(ref.setCode);
            if (set === undefined) return Effect.succeed(null);
            const docId = cardDocId(set.tcgdexId, padLocalId(ref.collectorNumber, set.paddingWidth));
            return Effect.tryPromise({
              catch: (err) => classifyFirestoreError("cardSearch.getByRefs.cardLookup", err),
              try: () => db.collection(CARDS_COLLECTION).doc(docId).get(),
            });
          }),
          { concurrency: "unbounded" },
        );

        const results: CardSearchResult[] = [];
        for (const snap of cardSnaps) {
          if (snap?.exists) {
            results.push(docToResult(snap.id, snap.data() ?? {}));
          }
        }
        return results;
      }).pipe(
        Effect.withSpan("db.cardSearch.getByRefs", {
          attributes: { "db.cardSearch.refCount": refs.length },
        }),
      ),

    listStandard: (opts) =>
      Effect.tryPromise({
        catch: (err) => classifyFirestoreError("cardSearch.listStandard", err),
        try: async () => {
          const min = regMarkFloor(opts?.regMarkMin);
          const max = normalizeRegMark(opts?.regMarkMax);
          let query: FirebaseFirestore.Query = db
            .collection(CARDS_COLLECTION)
            .where("regulationMark", ">=", min);
          if (max !== undefined) {
            query = query.where("regulationMark", "<=", max);
          }
          const snap = await query.get();
          return snap.docs.map((doc) => docToResult(doc.id, doc.data() ?? {}));
        },
      }).pipe(Effect.withSpan("db.cardSearch.listStandard")),

    listBasicEnergy: () =>
      Effect.tryPromise({
        catch: (err) => classifyFirestoreError("cardSearch.listBasicEnergy", err),
        try: async () => {
          const snap = await db.collection(CARDS_COLLECTION).where("energyType", "==", "Normal").get();
          return snap.docs.map((doc) => docToResult(doc.id, doc.data() ?? {}));
        },
      }).pipe(Effect.withSpan("db.cardSearch.listBasicEnergy")),

    searchByToken: (token, opts) =>
      executeTokenQuery(token, opts).pipe(
        Effect.withSpan("db.cardSearch.searchByToken", { attributes: { "db.cardSearch.token": token } }),
      ),

    searchByTokens: (tokens, opts) =>
      Effect.gen(function* () {
        if (tokens.length === 0) return [];
        if (tokens.length === 1) {
          return yield* executeTokenQuery(tokens[0]!, opts);
        }

        // Query with first token (caller should put rarest first), then filter
        const limit = Math.min(opts?.limit ?? DEFAULT_LIMIT, MAX_LIMIT);
        const primaryResults = yield* executeTokenQuery(tokens[0]!, {
          ...opts,
          limit: MAX_LIMIT, // Fetch more to account for filtering
        });

        // Client-side intersection: all remaining tokens must be present
        const remainingTokens = tokens.slice(1).map((t) => t.toLowerCase());

        const filtered = primaryResults.filter((result) => {
          // Rebuild tokens from result to check membership
          const resultText = [
            result.name,
            result.effect ?? "",
            ...(result.abilities ?? []).flatMap((a) => [a.name ?? "", a.effect ?? ""]),
            ...(result.attacks ?? []).flatMap((a) => [a.name ?? "", a.effect ?? ""]),
          ].join(" ").toLowerCase();

          return remainingTokens.every((t) => resultText.includes(t));
        });

        return filtered.slice(0, limit);
      }).pipe(
        Effect.withSpan("db.cardSearch.searchByTokens", {
          attributes: { "db.cardSearch.tokenCount": tokens.length },
        }),
      ),
  };
}

function ambiguousLiveCode(liveCode: string, tcgdexIds: readonly string[]) {
  return {
    _tag: "AmbiguousLiveCodeError" as const,
    liveCode,
    message: `Set data conflict — TCG Live code ${liveCode} maps to ${tcgdexIds.join(", ")}`,
    tcgdexIds,
  };
}

// ---------------------------------------------------------------------------
// Implementation
// ---------------------------------------------------------------------------

function docToResult(docId: string, data: FirebaseFirestore.DocumentData): CardSearchResult {
  return {
    abilities: Array.isArray(data.abilities) ? data.abilities : null,
    attacks: Array.isArray(data.attacks)
      ? data.attacks.map((a) =>
          a !== null && typeof a === "object" && typeof a.damage === "number"
            ? { ...a, damage: String(a.damage) }
            : a,
        )
      : null,
    category: typeof data.category === "string" ? data.category : null,
    dexId: Array.isArray(data.dexId) ? data.dexId.filter((n: unknown): n is number => typeof n === "number") : null,
    docId,
    effect: typeof data.effect === "string" ? data.effect : null,
    energyType: typeof data.energyType === "string" ? data.energyType : null,
    evolveFrom: typeof data.evolveFrom === "string" ? data.evolveFrom : null,
    hp: typeof data.hp === "number" ? data.hp : null,
    image: resolveCardImage(data.setId, data.localId, data.image),
    liveCode: typeof data.liveCode === "string" ? data.liveCode : null,
    localId: typeof data.localId === "string" ? data.localId : null,
    name: typeof data.name === "string" ? data.name : "Unknown",
    rarity: typeof data.rarity === "string" ? data.rarity : null,
    regulationMark: typeof data.regulationMark === "string" ? data.regulationMark : null,
    resistances: Array.isArray(data.resistances) ? data.resistances : null,
    retreat: typeof data.retreat === "number" ? data.retreat : null,
    searchTokens: Array.isArray(data.searchTokens)
      ? data.searchTokens.filter((t): t is string => typeof t === "string")
      : [],
    setId: typeof data.setId === "string" ? data.setId : null,
    setName: typeof data.setName === "string" ? data.setName : "",
    stage: typeof data.stage === "string" ? data.stage : null,
    subtypes: Array.isArray(data.subtypes) ? data.subtypes.filter((s: unknown): s is string => typeof s === "string") : null,
    suffix: typeof data.suffix === "string" ? data.suffix : null,
    trainerType: typeof data.trainerType === "string" ? data.trainerType : null,
    types: Array.isArray(data.types) ? data.types.filter((t: unknown): t is string => typeof t === "string") : null,
    weaknesses: Array.isArray(data.weaknesses) ? data.weaknesses : null,
  };
}

function playableSetFromDoc(doc: FirebaseFirestore.QueryDocumentSnapshot): PlayableSetDoc {
  const data = doc.data();
  return {
    liveCode: typeof data.liveCode === "string" ? data.liveCode : doc.id,
    paddingWidth: typeof data.paddingWidth === "number" ? data.paddingWidth : DEFAULT_PADDING_WIDTH,
    tcgdexId: typeof data.tcgdexId === "string" ? data.tcgdexId : doc.id,
  };
}

/**
 * Build the card image URL: the self-hosted CDN for modern (sv + me) sets, or
 * the stored TCGdex image for legacy sets we do not self-host. Returns null
 * when no image is resolvable.
 */
function resolveCardImage(setId: unknown, localId: unknown, storedImage: unknown): null | string {
  if (
    typeof setId === "string" && setId !== ""
    && isSelfHostedSetId(setId)
    && typeof localId === "string" && localId !== ""
  ) {
    return cardImageUrl(setId, localId);
  }
  if (typeof storedImage === "string" && storedImage !== "") {
    if (/\.(png|webp|jpg|jpeg)$/i.test(storedImage)) return storedImage;
    return `${storedImage}/high.webp`;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Layer
// ---------------------------------------------------------------------------

export const CardSearchLayer = Layer.effect(
  CardSearch,
  Effect.map(FirestoreClient, (client) => makeCardSearch(client.db)),
);

export const CardSearchLive = CardSearchLayer.pipe(
  Layer.provide(FirestoreClientLive),
);
