import type { Firestore } from '@google-cloud/firestore';

import { Context, Layer } from 'effect';

import { getDb } from './firestore.js';

export interface FirestoreClient {
  readonly db: Firestore;
}

export const FirestoreClient = Context.GenericTag<FirestoreClient>('@pokedojo/FirestoreClient');

export const FirestoreClientLive = Layer.sync(FirestoreClient, () => ({ db: getDb() }));
