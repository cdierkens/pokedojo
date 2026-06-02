/**
 * CreatorHistory — Firestore service for tracking which content creators
 * have been featured across newsletter editions.
 *
 * Used to dampen over-representation of a single creator across consecutive editions.
 */
import { Context, Data, Effect, Layer } from "effect";

import { FirestoreClient } from "./store.js";

// --- Types ---

export interface CreatorAppearance {
  readonly creatorId: string;
  readonly editionId: string;
  readonly featuredAt: string;
  readonly storyCount: number;
}

export interface CreatorAppearanceInput {
  readonly creatorId: string;
  readonly storyCount: number;
}

export interface CreatorHistoryCollection {
  readonly add: (row: unknown) => Promise<{ readonly id: string }>;
  readonly where: (
    fieldPath: string,
    opStr: string,
    value: unknown,
  ) => {
    readonly get: () => Promise<CreatorHistoryQuerySnapshot>;
    readonly orderBy: (
      field: string,
      direction?: string,
    ) => { readonly get: () => Promise<CreatorHistoryQuerySnapshot> };
  };
}

export interface CreatorHistoryDb {
  readonly collection: (name: string) => CreatorHistoryCollection;
}

/** Minimal Firestore interface needed by this service (for testability) */
export interface CreatorHistoryDocSnapshot {
  readonly data: () => unknown;
}

export interface CreatorHistoryQuerySnapshot {
  readonly docs: readonly CreatorHistoryDocSnapshot[];
}

export interface CreatorHistoryService {
  readonly getRecentAppearances: (
    lookbackWeeks: number,
  ) => Effect.Effect<readonly CreatorAppearance[], CreatorHistoryError>;
  readonly recordAppearances: (
    editionId: string,
    creators: readonly CreatorAppearanceInput[],
  ) => Effect.Effect<void, CreatorHistoryError>;
}

// --- Service interface ---

export class CreatorHistoryError extends Data.TaggedError("CreatorHistoryError")<{
  readonly message: string;
}> {}

export const CreatorHistory = Context.GenericTag<CreatorHistoryService>(
  "@pokedojo/CreatorHistory",
);

// --- Factory (for testing with mock DB) ---

const COLLECTION = "creator_appearances";
const MILLISECONDS_PER_WEEK = 7 * 24 * 60 * 60 * 1000;

export function makeCreatorHistoryService(
  db: CreatorHistoryDb,
  now: () => Date = () => new Date(),
): CreatorHistoryService {
  const col = db.collection(COLLECTION);

  return {
    getRecentAppearances: (
      lookbackWeeks: number,
    ): Effect.Effect<readonly CreatorAppearance[], CreatorHistoryError> =>
      Effect.tryPromise({
        catch: (e) =>
          new CreatorHistoryError({
            message: `Failed to query creator history: ${String(e)}`,
          }),
        try: async () => {
          const cutoff = new Date(
            now().getTime() - lookbackWeeks * MILLISECONDS_PER_WEEK,
          );

          const snapshot = await col
            .where("featuredAt", ">=", cutoff.toISOString())
            .orderBy("featuredAt", "desc")
            .get();

          return snapshot.docs.map((doc) => {
            const raw = doc.data();
            return toCreatorAppearance(raw);
          });
        },
      }),

    recordAppearances: (
      editionId: string,
      creators: readonly CreatorAppearanceInput[],
    ): Effect.Effect<void, CreatorHistoryError> =>
      Effect.tryPromise({
        catch: (e) =>
          new CreatorHistoryError({
            message: `Failed to record creator appearances: ${String(e)}`,
          }),
        try: async () => {
          const timestamp = now().toISOString();

          for (const creator of creators) {
            await col.add({
              creatorId: creator.creatorId,
              editionId,
              featuredAt: timestamp,
              storyCount: creator.storyCount,
            });
          }
        },
      }),
  };
}

function toCreatorAppearance(raw: unknown): CreatorAppearance {
  const record = toRecord(raw);
  return {
    creatorId: typeof record.creatorId === "string" ? record.creatorId : "",
    editionId: typeof record.editionId === "string" ? record.editionId : "",
    featuredAt: typeof record.featuredAt === "string" ? record.featuredAt : "",
    storyCount: typeof record.storyCount === "number" ? record.storyCount : 0,
  };
}

function toRecord(value: unknown): Record<string, unknown> {
  if (typeof value === "object" && value !== null) {
    // Object.fromEntries + Object.entries is assertion-free
    return Object.fromEntries(Object.entries(value));
  }
  return {};
}

// --- Live layer (uses FirestoreClient directly) ---

export const CreatorHistoryLive = Layer.effect(
  CreatorHistory,
  Effect.map(FirestoreClient, (client) => {
    const col = client.instance.collection(COLLECTION);

    const service: CreatorHistoryService = {
      getRecentAppearances: (
        lookbackWeeks: number,
      ): Effect.Effect<readonly CreatorAppearance[], CreatorHistoryError> =>
        Effect.tryPromise({
          catch: (e) =>
            new CreatorHistoryError({
              message: `Failed to query creator history: ${String(e)}`,
            }),
          try: async () => {
            const cutoff = new Date(
              Date.now() - lookbackWeeks * MILLISECONDS_PER_WEEK,
            );

            const snapshot = await col
              .where("featuredAt", ">=", cutoff.toISOString())
              .orderBy("featuredAt", "desc")
              .get();

            return snapshot.docs.map((doc) => toCreatorAppearance(doc.data()));
          },
        }),

      recordAppearances: (
        editionId: string,
        creators: readonly CreatorAppearanceInput[],
      ): Effect.Effect<void, CreatorHistoryError> =>
        Effect.tryPromise({
          catch: (e) =>
            new CreatorHistoryError({
              message: `Failed to record creator appearances: ${String(e)}`,
            }),
          try: async () => {
            const timestamp = new Date().toISOString();

            for (const creator of creators) {
              await col.add({
                creatorId: creator.creatorId,
                editionId,
                featuredAt: timestamp,
                storyCount: creator.storyCount,
              });
            }
          },
        }),
    };

    return service;
  }),
);
