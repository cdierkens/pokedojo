/**
 * CardClassifier Firestore Implementation
 *
 * Reads cached card role classifications from `card_roles` collection.
 * On cache miss, delegates to an LLM classifier interface, then caches results.
 */
import type { AxisId, CardRoleEntry } from "@pokedojo/logic";

import { Effect, Layer } from "effect";

import type { CardClassifier, CardClassifierError, CardRoleMap } from "./card-classifier.js";
import type { FirestoreInfraError } from "./errors.js";

import { FirestoreClient, FirestoreClientLive } from "../firestore-client.js";
import { CardClassifier as CardClassifierTag } from "./card-classifier.js";
import { classifyFirestoreError } from "./errors.js";

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const CARD_ROLES_COLLECTION = "card_roles";

// ---------------------------------------------------------------------------
// LLM Classifier Interface (injected dependency)
// ---------------------------------------------------------------------------

export interface ClassifierDb {
  collection(name: string): {
    doc(id: string): {
      get(): Promise<{ data(): Record<string, unknown> | undefined; exists: boolean }>;
      set(data: Record<string, unknown>): Promise<unknown>;
    };
  };
}

// ---------------------------------------------------------------------------
// Minimal DB interface (for testability without type assertions)
// ---------------------------------------------------------------------------

export interface LlmClassifier {
  readonly classifyCards: (
    cardIds: readonly string[],
  ) => Effect.Effect<Map<string, readonly CardRoleEntry[]>, CardClassifierError>;
}

// ---------------------------------------------------------------------------
// Implementation
// ---------------------------------------------------------------------------

export function makeCardClassifier(
  db: ClassifierDb,
  llm: LlmClassifier,
): CardClassifier {
  const readOneDoc = (id: string) =>
    Effect.tryPromise({
      catch: (err) => classifyFirestoreError("cardClassifier.readCache", err),
      try: async () => {
        const snap = await db.collection(CARD_ROLES_COLLECTION).doc(id).get();
        return { id, snap };
      },
    });

  const readFromCache = (
    cardIds: readonly string[],
  ): Effect.Effect<
    { classified: Map<string, readonly CardRoleEntry[]>; unclassified: string[] },
    FirestoreInfraError
  > =>
    Effect.gen(function* () {
      const classified = new Map<string, readonly CardRoleEntry[]>();
      const unclassified: string[] = [];

      if (cardIds.length === 0) {
        return { classified, unclassified };
      }

      // Batch read all docs in parallel to avoid N+1 sequential round-trips
      const snapshots = yield* Effect.all(
        cardIds.map((id) => readOneDoc(id)),
        { concurrency: "unbounded" },
      );

      for (const { id, snap } of snapshots) {
        if (snap.exists) {
          const data = snap.data();
          const roles = Array.isArray(data?.roles) ? parseRoles(data.roles) : [];
          classified.set(id, roles);
        } else {
          unclassified.push(id);
        }
      }

      return { classified, unclassified };
    });

  const writeToCache = (
    classifications: ReadonlyMap<string, readonly CardRoleEntry[]>,
  ): Effect.Effect<void, FirestoreInfraError> =>
    Effect.tryPromise({
      catch: (err) => classifyFirestoreError("cardClassifier.writeCache", err),
      try: async () => {
        for (const [id, roles] of classifications) {
          const ref = db.collection(CARD_ROLES_COLLECTION).doc(id);
          await ref.set({
            classifiedAt: new Date().toISOString(),
            classifiedBy: "llm",
            roles: roles.map((r) => ({ axis: r.axis, strength: r.strength })),
          });
        }
      },
    });

  return {
    getCachedClassifications: (cardIds) => {
      const unique = [...new Set(cardIds)];
      return readFromCache(unique);
    },

    getClassifications: (cardIds) =>
      Effect.gen(function* () {
        const unique = [...new Set(cardIds)];
        if (unique.length === 0) return new Map() satisfies CardRoleMap;

        // Read cache
        const { classified, unclassified } = yield* readFromCache(unique);

        // If all cached, we're done
        if (unclassified.length === 0) return classified satisfies CardRoleMap;

        // Classify unknowns via LLM
        const newClassifications = yield* llm.classifyCards(unclassified);

        // Write to cache
        yield* writeToCache(newClassifications);

        // Merge
        for (const [id, roles] of newClassifications) {
          classified.set(id, roles);
        }

        return classified satisfies CardRoleMap;
      }),
  };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const VALID_AXES: ReadonlySet<string> = new Set<AxisId>([
  "consistency-setup",
  "disruption-control",
  "draw-search",
  "energy-accel",
  "gust-targeting",
  "recovery-tech",
  "switching-mobility",
]);

function isAxisId(value: string): value is AxisId {
  return VALID_AXES.has(value);
}

function parseRoles(raw: unknown[]): readonly CardRoleEntry[] {
  const roles: CardRoleEntry[] = [];
  for (const entry of raw) {
    if (typeof entry !== "object" || entry === null) continue;
    const record = toRecord(entry);
    if (typeof record.axis !== "string" || typeof record.strength !== "number") continue;
    if (!isAxisId(record.axis)) continue;
    const strength = Math.max(0, Math.min(10, record.strength));
    if (!Number.isFinite(strength)) continue;
    roles.push({ axis: record.axis, strength });
  }
  return roles;
}

function toRecord(value: object): Record<string, unknown> {
  // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- boundary narrowing from unknown object
  return value as Record<string, unknown>;
}

// ---------------------------------------------------------------------------
// Layer
// ---------------------------------------------------------------------------

export const CardClassifierLayer = Layer.effect(
  CardClassifierTag,
  Effect.gen(function* () {
    const { db } = yield* FirestoreClient;
    // This layer is for cache-only usage. The LLM errors if called, preventing
    // accidental cache poisoning with empty classifications.
    const noopLlm: LlmClassifier = {
      classifyCards: () =>
        Effect.fail({
          _tag: "ClassifierError",
          cause: undefined,
          message: "LLM classifier not configured — this layer supports cache-only reads. Provide a real LlmClassifier for full classification.",
        }),
    };
    return makeCardClassifier(db, noopLlm);
  }),
);

export const CardClassifierLive = CardClassifierLayer.pipe(
  Layer.provide(FirestoreClientLive),
);
