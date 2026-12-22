/**
 * CreatorHistory — Firestore service for tracking which content creators
 * have been featured across newsletter editions.
 *
 * Used to dampen over-representation of a single creator across consecutive editions.
 */
import { Context, Data, Effect, Layer } from "effect";

import type { EditionDocument } from "./store.js";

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
  readonly doc: (id: string) => {
    readonly create: (row: Record<string, unknown>) => Promise<unknown>;
  };
  readonly where: (
    fieldPath: string,
    opStr: FirebaseFirestore.WhereFilterOp,
    value: unknown,
  ) => {
    readonly get: () => Promise<CreatorHistoryQuerySnapshot>;
    readonly orderBy: (
      field: string,
      direction?: FirebaseFirestore.OrderByDirection,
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
  readonly cause?: unknown;
  readonly message: string;
}> {}

export const CreatorHistory = Context.GenericTag<CreatorHistoryService>(
  "@pokedojo/CreatorHistory",
);

// --- Factory (for testing with mock DB) ---

const COLLECTION = "creator_appearances";
const MILLISECONDS_PER_WEEK = 7 * 24 * 60 * 60 * 1000;

export function countCreatorAppearances(
  edition: Pick<EditionDocument, "sections">,
): readonly CreatorAppearanceInput[] {
  const counts = new Map<string, number>();
  for (const section of edition.sections) {
    for (const story of section.stories) {
      for (const source of story.sources) {
        counts.set(source.label, (counts.get(source.label) ?? 0) + 1);
      }
    }
  }
  return Array.from(counts.entries())
    .map(([creatorId, storyCount]) => ({ creatorId, storyCount }))
    .sort((a, b) => b.storyCount - a.storyCount || a.creatorId.localeCompare(b.creatorId));
}

export function creatorAppearanceDocId(editionId: string, creatorId: string): string {
  return `${editionId}__${encodeURIComponent(creatorId)}`;
}

export function makeCreatorHistoryService(
  db: CreatorHistoryDb,
  now: () => Date = () => new Date(),
): CreatorHistoryService {
  return serviceForCollection(db.collection(COLLECTION), now);
}

function appearanceRow(
  editionId: string,
  creator: CreatorAppearanceInput,
  timestamp: string,
): Record<string, unknown> {
  return {
    creatorId: creator.creatorId,
    editionId,
    featuredAt: timestamp,
    storyCount: creator.storyCount,
  };
}

function firestoreCollection(
  collection: FirebaseFirestore.CollectionReference,
): CreatorHistoryCollection {
  return {
    doc: (id) => {
      const ref = collection.doc(id);
      return {
        create: (row) => ref.create(row),
      };
    },
    where: (fieldPath, opStr, value) => {
      const query = collection.where(fieldPath, opStr, value);
      return {
        get: async () => query.get(),
        orderBy: (field, direction) => {
          const ordered = direction
            ? query.orderBy(field, direction)
            : query.orderBy(field);
          return { get: async () => ordered.get() };
        },
      };
    },
  };
}

function isAlreadyExistsError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  if ("code" in error) {
    const code = error.code;
    if (code === 6 || code === "already-exists" || code === "ALREADY_EXISTS") {
      return true;
    }
  }
  if ("status" in error && error.status === "ALREADY_EXISTS") return true;
  return false;
}

function serviceForCollection(
  col: CreatorHistoryCollection,
  now: () => Date,
): CreatorHistoryService {
  return {
    getRecentAppearances: (
      lookbackWeeks: number,
    ): Effect.Effect<readonly CreatorAppearance[], CreatorHistoryError> =>
      Effect.tryPromise({
        catch: (cause) =>
          new CreatorHistoryError({
            cause,
            message: `Failed to query creator history: ${String(cause)}`,
          }),
        try: async () => {
          const cutoff = new Date(
            now().getTime() - lookbackWeeks * MILLISECONDS_PER_WEEK,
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
      Effect.gen(function* () {
        if (creators.length === 0) return;
        const timestamp = now().toISOString();

        for (const creator of creators) {
          const result = yield* Effect.either(
            Effect.tryPromise({
              catch: (cause) =>
                new CreatorHistoryError({
                  cause,
                  message: `Failed to record creator appearances: ${String(cause)}`,
                }),
              try: () =>
                col
                  .doc(creatorAppearanceDocId(editionId, creator.creatorId))
                  .create(appearanceRow(editionId, creator, timestamp)),
            }),
          );

          if (result._tag === "Left" && !isAlreadyExistsError(result.left.cause)) {
            return yield* Effect.fail(result.left);
          }
        }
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
  Effect.map(FirestoreClient, (client) =>
    serviceForCollection(
      firestoreCollection(client.instance.collection(COLLECTION)),
      () => new Date(),
    ),
  ),
);
