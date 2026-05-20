import { Firestore, Timestamp } from "@google-cloud/firestore";

/**
 * Native Google Cloud Firestore Client
 */
export const db = new Firestore({
  projectId: process.env.GOOGLE_CLOUD_PROJECT || "pokemon-496719",
});

export const USERS_COLLECTION = "users";

export interface UserDoc {
  email: string;
  displayName?: string;
  photoUrl?: string;
  isWaitlisted: boolean;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

/**
 * Add a user to the waitlist (upsert)
 */
export async function addToWaitlist(email: string) {
  const userRef = db.collection(USERS_COLLECTION).doc(email.toLowerCase());
  
  await userRef.set({
    email: email.toLowerCase(),
    isWaitlisted: true,
    updatedAt: Timestamp.now(),
  }, { merge: true });

  // If it's a new user, add createdAt
  const doc = await userRef.get();
  if (!doc.get("createdAt")) {
    await userRef.update({
      createdAt: Timestamp.now(),
    });
  }

  return { email: email.toLowerCase() };
}

// Firestore scenario collections
export {
  SCENARIOS_COLLECTION,
  USER_PROGRESS_COLLECTION,
  scenariosRef,
  userProgressRef,
  scenarioDocRef,
  userProgressDocRef,
} from './scenarios.js';
export type { ScenarioDoc, UserProgressDoc } from './scenarios.js';

export { ScenarioQueries, ScenarioNotFoundError } from './queries/scenarios.js';
