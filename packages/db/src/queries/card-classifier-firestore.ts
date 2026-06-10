/**
 * CardClassifier Firestore Implementation
 *
 * Reads cached card role classifications from `card_roles` collection.
 * On cache miss, delegates to an LLM classifier interface, then caches results.
 */
import type { AxisId, CardRoleEntry } from "@pokedojo/logic";
import { Effect, Layer } from "effect";

import type { FirestoreInfraError } from "./errors.js";
import type { CardClassifier, CardClassifierError, CardRoleMap } from "./card-classifier.js";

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

export interface LlmClassifier {
  readonly classifyCards: (
    cardNames: readonly string[],
  ) => Effect.Effect<Map<string, readonly CardRoleEntry[]>, CardClassifierError>;
}

// ---------------------------------------------------------------------------
// Minimal DB interface (for testability without type assertions)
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
// Implementation
// ---------------------------------------------------------------------------

export function makeCardClassifier(
  db: ClassifierDb,
  llm: LlmClassifier,
): CardClassifier {
  const readFromCache = (
    cardNames: readonly string[],
  ): Effect.Effect<
    { classified: Map<string, readonly CardRoleEntry[]>; unclassified: string[] },
    FirestoreInfraError
  > =>
    Effect.tryPromise({
      catch: (err) => classifyFirestoreError("cardClassifier.readCache", err),
      try: async () => {
        const classified = new Map<string, readonly CardRoleEntry[]>();
        const unclassified: string[] = [];

        if (cardNames.length === 0) {
          return { classified, unclassified };
        }

        // Read each doc individually (Firestore getAll not always available in mocks)
        for (const name of cardNames) {
          const snap = await db.collection(CARD_ROLES_COLLECTION).doc(name).get();
          if (snap.exists) {
            const data = snap.data();
            const roles = Array.isArray(data?.roles) ? parseRoles(data.roles) : [];
            classified.set(name, roles);
          } else {
            unclassified.push(name);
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
        for (const [name, roles] of classifications) {
          const ref = db.collection(CARD_ROLES_COLLECTION).doc(name);
          await ref.set({
            classifiedAt: new Date().toISOString(),
            classifiedBy: "llm",
            roles: roles.map((r) => ({ axis: r.axis, strength: r.strength })),
          });
        }
      },
    });

  return {
    getCachedClassifications: (cardNames) => {
      const unique = [...new Set(cardNames)];
      return readFromCache(unique);
    },

    getClassifications: (cardNames) =>
      Effect.gen(function* () {
        const unique = [...new Set(cardNames)];
        if (unique.length === 0) return new Map() satisfies CardRoleMap;

        // Read cache
        const { classified, unclassified } = yield* readFromCache(unique);

        // If all cached, we're done
        if (unclassified.length === 0) return classified satisfies CardRoleMap;

        // Classify unknowns via LLM
        const newClassifications = yield* llm.classifyCards(unclassified);

        // Write to cache (fire-and-forget is fine, but we'll await for test determinism)
        yield* writeToCache(newClassifications);

        // Merge
        for (const [name, roles] of newClassifications) {
          classified.set(name, roles);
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
      classifyCards: (names) =>
        Effect.succeed(new Map(names.map((n) => [n, []]))),
    };
    return makeCardClassifier(db, noopLlm);
  }),
);

export const CardClassifierLive = CardClassifierLayer.pipe(
  Layer.provide(FirestoreClientLive),
);
