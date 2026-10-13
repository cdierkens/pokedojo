import { Firestore, Timestamp } from '@google-cloud/firestore';
import { Effect } from 'effect';

import type { ScopedDb } from './scoped-db.js';

let _db: Firestore | null = null;

/** The database `getDb` connects to. */
export function firestoreDatabaseId(): string {
  return process.env.FIRESTORE_DATABASE_ID ?? '(default)';
}

/** The project `getDb` connects to. */
export function firestoreProjectId(): string {
  return process.env.GOOGLE_CLOUD_PROJECT ?? 'pokemon-496719';
}

export function getDb(): Firestore {
  if (!_db) {
    const projectId = firestoreProjectId();
    const databaseId = firestoreDatabaseId();
    const credPath = process.env.GOOGLE_APPLICATION_CREDENTIALS;
    const credSource = credPath ? `file:${credPath}` : 'default-credentials';
    writeStderrLine(`[firestore] Initializing: project=${projectId}, database=${databaseId}, credentials=${credSource}`);
    _db = new Firestore({ databaseId, projectId });
  }
  return _db;
}

function writeStderrLine(message: string): void {
  process.stderr.write(`${message}\n`);
}

export { Timestamp };

export const WAITLIST_COLLECTION = 'waitlist';

export interface UserDoc {
  createdAt: Timestamp;
  displayName?: string;
  email: string;
  environment?: 'dev' | 'prod';
  isWaitlisted: boolean;
  photoUrl?: string;
  updatedAt: Timestamp;
}

export class ListWaitlistError {
  readonly _tag = "ListWaitlistError";
  constructor(readonly cause: unknown) {}
}

export function addToWaitlist(scopedDb: ScopedDb, email: string) {
  const userRef = scopedDb.scopedCollection(WAITLIST_COLLECTION).doc(email.toLowerCase());

  return Effect.tryPromise({
    catch: (error) => new Error(`Failed to add to waitlist: ${error}`),
    try: async () => {
      await userRef.set({
        email: email.toLowerCase(),
        isWaitlisted: true,
        updatedAt: Timestamp.now(),
      }, { merge: true });

      const doc = await userRef.get();
      if (!doc.get("createdAt")) {
        await userRef.update({
          createdAt: Timestamp.now(),
        });
      }

      return { email: email.toLowerCase() };
    },
  });
}

export function listWaitlistEmails(scopedDb: ScopedDb) {
  return Effect.tryPromise({
    catch: (error) => new ListWaitlistError(error),
    try: async () => {
      const snapshot = await scopedDb
        .scopedCollection(WAITLIST_COLLECTION)
        .where("isWaitlisted", "==", true)
        .get();

      const seen = new Set<string>();
      const emails: string[] = [];

      for (const doc of snapshot.docs) {
        const raw: unknown = doc.get("email");
        if (typeof raw !== "string") continue;
        const normalized = raw.trim().toLowerCase();
        if (!normalized?.includes("@")) continue;
        if (seen.has(normalized)) continue;
        seen.add(normalized);
        emails.push(normalized);
      }

      return emails;
    },
  });
}
