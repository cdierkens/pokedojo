import { Firestore, Timestamp } from "@google-cloud/firestore";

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

export const USERS_COLLECTION = "users";

export interface UserDoc {
  email: string;
  displayName?: string;
  photoUrl?: string;
  isWaitlisted: boolean;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export async function addToWaitlist(email: string) {
  const db = getDb();
  const userRef = db.collection(USERS_COLLECTION).doc(email.toLowerCase());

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
}
