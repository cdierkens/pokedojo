import type { Firestore } from "@google-cloud/firestore";

/**
 * EditionStore — Firestore persistence for newsletter editions.
 *
 * Stores curated newsletter editions as documents in the `newsletter_editions` collection.
 * Document ID is the edition date string (e.g., "2026-05-26").
 */
import { Context, Effect, Layer, Schema } from "effect";

import { EditionReadError, EditionWriteError } from "./errors.js";

// --- Types ---

export interface EditionDocument {
  readonly generatedAt: string;
  readonly id: string;
  readonly intro: string;
  readonly itemCount: number;
  readonly runId: string;
  readonly sections: readonly {
    readonly category: string;
    readonly emoji: string;
    readonly stories: readonly {
      readonly blurb: string;
      readonly headline: string;
      readonly highlights?: readonly {
        readonly reason: string;
        readonly url: string;
      }[];
      readonly imageUrl?: null | string;
      readonly sources: readonly {
        readonly label: string;
        readonly title: string;
        readonly url: string;
      }[];
    }[];
  }[];
  readonly sentAt?: string;
  readonly status: "approved" | "draft" | "sent";
}

const EditionDocumentSchema = Schema.Struct({
  generatedAt: Schema.String,
  id: Schema.String,
  intro: Schema.String,
  itemCount: Schema.Number,
  runId: Schema.String,
  sections: Schema.Array(Schema.Struct({
    category: Schema.String,
    emoji: Schema.String,
    stories: Schema.Array(Schema.Struct({
      blurb: Schema.String,
      headline: Schema.String,
      highlights: Schema.optional(Schema.Array(Schema.Struct({
        reason: Schema.String,
        url: Schema.String,
      }))),
      imageUrl: Schema.optional(Schema.String),
      sources: Schema.Array(Schema.Struct({
        label: Schema.String,
        title: Schema.String,
        url: Schema.String,
      })),
    })),
  })),
  sentAt: Schema.optional(Schema.String),
  status: Schema.Literal("draft", "approved", "sent"),
});

export interface EditionStore {
  readonly getEdition: (
    id: string,
  ) => Effect.Effect<EditionDocument | null, EditionReadError>;
  readonly listEditions: (
    limit: number,
  ) => Effect.Effect<readonly EditionDocument[], EditionReadError>;
  readonly saveEdition: (
    edition: EditionDocument,
  ) => Effect.Effect<void, EditionWriteError>;
  readonly updateStatus: (
    id: string,
    status: EditionDocument["status"],
    sentAt?: string,
  ) => Effect.Effect<void, EditionWriteError>;
}

// --- Service interface ---

function decodeEditionDocument(raw: unknown): EditionDocument {
  return Schema.decodeUnknownSync(EditionDocumentSchema, { onExcessProperty: "ignore" })(raw);
}

export const EditionStore = Context.GenericTag<EditionStore>(
  "@pokedojo/EditionStore",
);

// --- Firestore client tag ---

export interface FirestoreClient {
  readonly instance: Firestore;
}

export const FirestoreClient = Context.GenericTag<FirestoreClient>(
  "@pokedojo/FirestoreClient",
);

// --- Live implementation ---

const COLLECTION = "newsletter_editions";

export const EditionStoreLive = Layer.effect(
  EditionStore,
  Effect.map(FirestoreClient, (client) => {
    const col = client.instance.collection(COLLECTION);

    return {
      getEdition: (
        id: string,
      ): Effect.Effect<EditionDocument | null, EditionReadError> =>
        Effect.tryPromise({
          catch: (e) =>
            new EditionReadError({
              message: `Failed to read edition ${id}: ${String(e)}`,
            }),
          try: async () => {
            const doc = await col.doc(id).get();
            if (!doc.exists) return null;
            return decodeEditionDocument({ id: doc.id, ...doc.data() });
          },
        }),

      listEditions: (
        limit: number,
      ): Effect.Effect<readonly EditionDocument[], EditionReadError> =>
        Effect.tryPromise({
          catch: (e) =>
            new EditionReadError({
              message: `Failed to list editions: ${String(e)}`,
            }),
          try: async () => {
            const snapshot = await col
              .orderBy("generatedAt", "desc")
              .limit(limit)
              .get();
            return snapshot.docs.map(
              (doc) => decodeEditionDocument({ id: doc.id, ...doc.data() }),
            );
          },
        }),

      saveEdition: (
        edition: EditionDocument,
      ): Effect.Effect<void, EditionWriteError> =>
        Effect.tryPromise({
          catch: (e) =>
            new EditionWriteError({
              message: `Failed to save edition ${edition.id}: ${String(e)}`,
            }),
          try: async () => {
            const docRef = col.doc(edition.id);
            // Write latest (top-level doc for web app reads)
            await docRef.set(edition);
            // Write versioned copy to runs subcollection
            await docRef.collection("runs").doc(edition.runId).set(edition);
          },
        }),

      updateStatus: (
        id: string,
        status: EditionDocument["status"],
        sentAt?: string,
      ): Effect.Effect<void, EditionWriteError> =>
        Effect.tryPromise({
          catch: (e) =>
            new EditionWriteError({
              message: `Failed to update edition ${id} status: ${String(e)}`,
            }),
          try: async () => {
            const update: Record<string, unknown> = { status };
            if (sentAt) update.sentAt = sentAt;
            await col.doc(id).update(update);
          },
        }),
    };
  }),
);
