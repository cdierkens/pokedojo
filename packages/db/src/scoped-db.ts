import { Firestore, Query, WriteResult } from '@google-cloud/firestore';
import { Context, Effect, Layer } from 'effect';

import { isScoped } from './collections.js';
import { FirestoreClient, FirestoreClientLive } from './firestore-client.js';
import { getDb } from './firestore.js';

export interface ScopedDb {
  readonly db: Firestore;
  readonly environment: 'dev' | 'prod';
  readonly scopedCollection: (name: string) => ScopedCollection;
}

interface ScopedCollection {
  doc(id: string): ScopedDocumentReference;
  where(fieldPath: string, opStr: FirebaseFirestore.WhereFilterOp, value: unknown): Query;
}

interface ScopedDocumentReference {
  get(): Promise<FirebaseFirestore.DocumentSnapshot>;
  set(data: Record<string, unknown>, options?: FirebaseFirestore.SetOptions): Promise<WriteResult>;
  update(data: Record<string, unknown>): Promise<WriteResult>;
}

export const ScopedDb = Context.GenericTag<ScopedDb>('@pokedojo/ScopedDb');

const buildScopedDb = (db: Firestore, environment: 'dev' | 'prod'): ScopedDb => {
  return {
    db,
    environment,
    scopedCollection: (name: string) => {
      const base = db.collection(name);
      const scoped = isScoped(name);

      return {
        doc: (id: string) => {
          const ref = base.doc(id);
          return {
            get: () => ref.get(),
            set: (data, options) => {
              const scopedData = scoped
                ? { ...data, environment }
                : data;
              return ref.set(scopedData, options ?? {});
            },
            update: (data) => ref.update(data),
          };
        },
        where: (fieldPath, opStr, value) =>
          scoped
            ? base.where(fieldPath, opStr, value).where('environment', '==', environment)
            : base.where(fieldPath, opStr, value),
      };
    },
  };
};

export const ScopedDbLayer = Layer.effect(
  ScopedDb,
  Effect.gen(function* () {
    const { db } = yield* FirestoreClient;
    const environment: 'dev' | 'prod' = process.env.POKEDOJO_ENV === 'prod' ? 'prod' : 'dev';
    return buildScopedDb(db, environment);
  }),
);

export const ScopedDbLive = ScopedDbLayer.pipe(Layer.provide(FirestoreClientLive));

export const makeScopedDb = (): ScopedDb => {
  return buildScopedDb(getDb(), process.env.POKEDOJO_ENV === 'prod' ? 'prod' : 'dev');
};

