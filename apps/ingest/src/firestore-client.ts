/**
 * FirestoreClient Effect service for dependency injection.
 * 
 * Instead of calling `getDb()` directly inside service implementations,
 * services depend on this tag. In production, provide `FirestoreClientLive`.
 * In tests, provide a mock implementation.
 */
import type { Firestore } from "@google-cloud/firestore";

import { getDb } from "@pokedojo/db";
import { Context, Layer } from "effect";

export interface FirestoreClient {
  readonly db: Firestore;
}

export const FirestoreClient = Context.GenericTag<FirestoreClient>("@pokedojo/FirestoreClient");

/**
 * Live implementation — delegates to the lazy `getDb()` singleton.
 */
export const FirestoreClientLive = Layer.sync(FirestoreClient, () =>
  FirestoreClient.of({ db: getDb() })
);
