import { Firestore, Timestamp } from '@google-cloud/firestore';
import { normalizeNewsletterEmail } from '@pokedojo/logic';
import { Data, Effect } from 'effect';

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

export interface UnsubscribeWaitlistResult {
  readonly updated: number;
}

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

export class UnsubscribeWaitlistError extends Data.TaggedError("UnsubscribeWaitlistError")<{
  readonly cause: unknown;
  readonly message: string;
}> {}

export function addToWaitlist(scopedDb: ScopedDb, email: string) {
  const normalizedEmail = normalizeNewsletterEmail(email);

  return Effect.tryPromise({
    catch: (error) => new Error(`Failed to add to waitlist: ${error}`),
    try: async () => {
      const userRef = scopedDb.scopedCollection(WAITLIST_COLLECTION).doc(normalizedEmail);

      await userRef.set({
        email: normalizedEmail,
        isWaitlisted: true,
        unsubscribedAt: null,
        updatedAt: Timestamp.now(),
      }, { merge: true });

      const doc = await userRef.get();
      if (!doc.get("createdAt")) {
        await userRef.update({
          createdAt: Timestamp.now(),
        });
      }

      return { email: normalizedEmail };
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
        const normalized = normalizeNewsletterEmail(raw);
        if (!normalized.includes("@")) continue;
        if (seen.has(normalized)) continue;
        seen.add(normalized);
        emails.push(normalized);
      }

      return emails;
    },
  });
}

export function unsubscribeFromWaitlist(
  scopedDb: ScopedDb,
  email: string,
): Effect.Effect<UnsubscribeWaitlistResult, UnsubscribeWaitlistError> {
  const target = normalizeNewsletterEmail(email);

  return Effect.gen(function* () {
    if (target.length === 0) {
      return { updated: 0 };
    }

    const snapshot = yield* Effect.tryPromise({
      catch: (cause) =>
        new UnsubscribeWaitlistError({ cause, message: "Failed to load waitlist subscribers" }),
      try: () =>
        scopedDb
          .scopedCollection(WAITLIST_COLLECTION)
          .where("isWaitlisted", "==", true)
          .get(),
    });

    const matches = snapshot.docs.filter((doc) => {
      const rawEmail: unknown = doc.get("email");
      const storedEmail = typeof rawEmail === "string" ? normalizeNewsletterEmail(rawEmail) : "";
      const docId = normalizeNewsletterEmail(doc.id);
      const storedEnvironment: unknown = doc.get("environment");
      const environmentMatches =
        typeof storedEnvironment !== "string" || storedEnvironment === scopedDb.environment;
      return environmentMatches && (storedEmail === target || docId === target);
    });

    const now = Timestamp.now();
    yield* Effect.forEach(
      matches,
      (doc) =>
        Effect.tryPromise({
          catch: (cause) =>
            new UnsubscribeWaitlistError({ cause, message: "Failed to unsubscribe from waitlist" }),
          try: () =>
            scopedDb
              .scopedCollection(WAITLIST_COLLECTION)
              .doc(doc.id)
              .update({
                isWaitlisted: false,
                unsubscribedAt: now,
                updatedAt: now,
              }),
        }),
      { concurrency: 1 },
    );

    return { updated: matches.length };
  });
}
