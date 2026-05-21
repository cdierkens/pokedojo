import { Layer, Context } from 'effect';
import { Firestore, CollectionReference, Query } from '@google-cloud/firestore';
import { getDb } from './firestore.js';
import { isScoped } from './collections.js';

export interface ScopedDb {
  readonly db: Firestore;
  readonly environment: 'dev' | 'prod';
  readonly scopedCollection: (name: string) => CollectionReference;
}

export const ScopedDb = Context.GenericTag<ScopedDb>('@pokedojo/ScopedDb');

export const ScopedDbLive = Layer.sync(ScopedDb, () => {
  const db = getDb();
  const env = process.env.POKEDOJO_ENV;
  const environment: 'dev' | 'prod' = env === 'prod' ? 'prod' : 'dev';

  return {
    db,
    environment,
    scopedCollection: (name: string) => {
      const ref = db.collection(name);
      if (isScoped(name)) {
        const originalWhere = ref.where.bind(ref);
        // Override where to auto-append environment filter
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (ref as any).where = (...args: Parameters<typeof originalWhere>): Query =>
          originalWhere(...args).where('environment', '==', environment);
      }
      return ref;
    },
  };
});
