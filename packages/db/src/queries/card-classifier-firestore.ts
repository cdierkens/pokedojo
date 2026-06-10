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
  const readFromCache = (
    cardIds: readonly string[],
  ): Effect.Effect<
    { classified: Map<string, readonly CardRoleEntry[]>; unclassified: string[] },
    FirestoreInfraError
  > =>
    Effect.tryPromise({
      catch: (err) => classifyFirestoreError("cardClassifier.readCache", err),
      try: async () => {
        const classified = new Map<string, readonly CardRoleEntry[]>();
        const unclassified: string[] = [];

        if (cardIds.length === 0) {
          return { classified, unclassified };
        }

        for (const id of cardIds) {
          const snap = await db.collection(CARD_ROLES_COLLECTION).doc(id).get();
          if (snap.exists) {
            const data = snap.data();
            const roles = Array.isArray(data?.roles) ? parseRoles(data.roles) : [];
            classified.set(id, roles);
          } else {
            unclassified.push(id);
          }
        }

        return { classified, unclassified };
      },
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
    roles.push({ axis: record.axis, strength: record.strength });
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
    // LLM classifier must be provided separately — not available here
    // This layer is for cache-only usage; full pipeline needs LLM layer too
    const noopLlm: LlmClassifier = {
      classifyCards: (ids) =>
        Effect.succeed(new Map(ids.map((id) => [id, []]))),
    };
    return makeCardClassifier(db, noopLlm);
  }),
);

export const CardClassifierLive = CardClassifierLayer.pipe(
  Layer.provide(FirestoreClientLive),
);
