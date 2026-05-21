import { Effect } from 'effect';
import { Firestore, Timestamp } from "@google-cloud/firestore";
import type { ScopedDb } from './scoped-db.js';

let _db: Firestore | null = null;

export function getDb(): Firestore {
  if (!_db) {
    _db = new Firestore({
      projectId: process.env.GOOGLE_CLOUD_PROJECT || "pokemon-496719",
      databaseId: process.env.FIRESTORE_DATABASE_ID || "(default)",
    });
  }
  return _db;
}

export { Timestamp };

export const WAITLIST_COLLECTION = "waitlist";

export interface UserDoc {
  email: string;
  displayName?: string;
  photoUrl?: string;
  isWaitlisted: boolean;
  environment?: 'dev' | 'prod';
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export function addToWaitlist(scopedDb: ScopedDb, email: string) {
  const userRef = scopedDb.scopedCollection(WAITLIST_COLLECTION).doc(email.toLowerCase());

  return Effect.tryPromise({
    try: async () => {
      await userRef.set({
        email: email.toLowerCase(),
        isWaitlisted: true,
        updatedAt: Timestamp.now(),
        environment: scopedDb.environment,
      }, { merge: true });

      const doc = await userRef.get();
      if (!doc.get("createdAt")) {
        await userRef.update({
          createdAt: Timestamp.now(),
        });
      }

      return { email: email.toLowerCase() };
    },
    catch: (error) => new Error(`Failed to add to waitlist: ${error}`),
  });
}
